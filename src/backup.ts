/**
 * 备份的导出 / 导入服务。
 *
 * 这一层负责「把库的卡片 + photos/ 里的原图」变成一个文件，以及反过来。
 * 文件格式本身在 `src/lib/backupFormat.ts`（零依赖纯函数，可测），
 * 这里只做三件事：读数据、落盘、写库。
 *
 * 两条铁律（都是「用户数据不可再生」逼出来的）：
 *
 * 1. **先在内存里全部校验通过，再动磁盘。**
 *    导入时任何一项校验不过（魔数、版本、清单、照片字节）就整体放弃，
 *    一个文件都不写。半恢复（写了一半照片、卡片没写）比不恢复更难收拾。
 *
 * 2. **按文件名匹配，不按完整 uri 匹配。**
 *    卡片里的 `photoPaths` 存的是 `file:///data/user/0/<包名>/files/photos/x.jpg`
 *    这种带前缀的完整 uri。备份来自别的设备时前缀不同，字符串一定不相等。
 *    备份清单里只存**文件名**，恢复时用本机 `photosDir()` 重新拼 uri。
 */
import { Directory, File, Paths } from 'expo-file-system';
import { FileMode } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {
  deleteCard,
  getCard,
  getSetting,
  listCards,
  listCardsWithParseIssues,
  saveCards,
  setSetting,
} from './database';
import { photosDir } from './photosDir';
import { THUMB_SUFFIX, fileNameCandidates } from './lib/photoPath';
import { bytesEqual, isSafePhotoName, splitName } from './lib/photoName';
import { randomSuffix } from './lib/id';
import {
  CITY_SETTING_KEY,
  LATITUDE_KEY,
  LOCATION_MODE_KEY,
  LONGITUDE_KEY,
  THEME_MODE_KEY,
} from './lib/settingKeys';
import {
  ensureThumbnailForRestoredPhoto,
  hasPhotosReadyTimedOut,
  whenPhotosReady,
  withPhotosBusyLock,
} from './photo';
import {
  BACKUP_VERSION,
  decodeBackup,
  encodeBackupHeader,
  type BackupCardEntry,
  type BackupManifest,
  type BackupPhotoEntry,
} from './lib/backupFormat';
import type { Card, TemplateName } from './types';

/** 备份文件的后缀与前缀。 */
const BACKUP_FILE_PREFIX = 'shadow-cast-backup-';
const BACKUP_FILE_SUFFIX = '.scbackup';

/**
 * 导入时允许选择的 mime 类型。
 *
 * `.scbackup` 没有注册的 mime 类型，Android 的文件选择器多半把它报成
 * `application/octet-stream`，所以第一个给这个；第二个「任意类型」是兜底，
 * 保证「有些文件管理器把未知类型报成别的」时用户仍然选得到这个文件。
 */
const BACKUP_MIME_TYPES = ['application/octet-stream', '*/*'];

/** 备份文件名里的时间戳（本地时间 `YYYYMMDD-HHmm`）。 */
function timestampForFileName(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

/** 照片目录是否存在就返回它，不存在就建出来。 */
function ensurePhotosDir(): Directory {
  const dir = photosDir();
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  return dir;
}

/**
 * 导出备份。
 *
 * 流程：读库里的卡片 → 按文件名读 `photos/` 里的**原始字节**（不重新压缩，
 * 缩略图也不备份——它可以再生成）→ 编码成一个文件 → 写到 cache 目录 →
 * 交给系统分享。
 *
 * 读不到字节的照片（文件已被系统回收等）会被跳过，并且**不会**写进卡片的
 * `photoPaths`：恢复之后指向一个不存在的文件，比没有这张照片更糟。
 */
export async function exportBackup(): Promise<{
  uri: string;
  cardCount: number;
  photoCount: number;
}> {
  // 用带解析状态的接口：photoPaths 损坏的卡片会被单独报出来，
  // 不能静默当成「没照片」导出（那会让用户以为备份完整，实际少了一堆引用）。
  // 这里仍只导出能解析的引用；未知卡片会在结果里通过控制台提示。
  const { cards, unknownPhotoPathCardIds } = listCardsWithParseIssues();
  if (unknownPhotoPathCardIds.length > 0) {
    console.warn(
      `备份导出：${unknownPhotoPathCardIds.length} 张卡片的照片引用无法解析，这些卡片的照片未纳入备份`
    );
  }

  // 1. 收集要备份的照片文件名（按文件名去重）。
  //    卡片里存的是 uri（可能百分号编码），这里按「解码后的名字 / 原样的名字」
  //    依次去目录里试，用**磁盘上真实存在的那个文件名**作。
  const dir = ensurePhotosDir();
  /** 卡片里的原始路径 → 磁盘上真实存在的文件名（读不到则为 null）。 */
  const resolved = new Map<string, string | null>();
  for (const card of cards) {
    for (const path of card.photoPaths) {
      if (resolved.has(path)) {
        continue;
      }
      let found: string | null = null;
      for (const candidate of fileNameCandidates(path)) {
        if (!candidate || candidate.endsWith(THUMB_SUFFIX)) {
          continue;
        }
        try {
          if (new File(dir, candidate).exists) {
            found = candidate;
            break;
          }
        } catch {
          // 名字非法（空串等）：当它不存在，继续试下一个候选。
        }
      }
      resolved.set(path, found);
    }
  }

  // 2. 不读字节：只记录哪些照片可读以及它们的字节数 / 校验和。
  //    流式导出时再逐张读盘，避免几十上百 MB 的照片字节全堆在 Map 里，
  //    又被调用方再拼一份整包（峰值约 2× 备份体积）。
  const photoMeta = new Map<string, { length: number; checksum: string }>();
  for (const name of resolved.values()) {
    if (!name || photoMeta.has(name)) {
      continue;
    }
    try {
      const file = new File(dir, name);
      if (!file.exists) {
        continue;
      }
      // digest 走原生层流式计算，不把字节读进 JS 堆。
      const checksum = await file.digest('SHA-256');
      photoMeta.set(name, { length: file.size, checksum });
    } catch {
      // 单张照片读不出来不该让整次导出失败：备份少一张图，
      // 好过用户点了导出却什么都没发生。
    }
  }

  // 3. 组清单。照片条目按文件名排序，保证同一批照片每次导出的字节序一致
  //    （便于比对两个备份文件）。
  const names = Array.from(photoMeta.keys()).sort();
  const photos: BackupPhotoEntry[] = names.map((name) => ({
    name,
    offset: 0,
    length: photoMeta.get(name)!.length,
    checksum: photoMeta.get(name)!.checksum,
  }));
  const backedUp = new Set(names);
  const backupCards: BackupCardEntry[] = cards.map((card) => ({
    id: card.id,
    date: card.date,
    weather: card.weather,
    mood: card.mood,
    location: card.location,
    caption: card.caption,
    template: card.template,
    // 清单里只存**文件名**（不是完整 uri）：备份要能跨设备还原。
    // 同一张照片可能被多个路径指到，去重。
    photoPaths: Array.from(
      new Set(
        card.photoPaths
          .map((path) => resolved.get(path))
          .filter((name): name is string => typeof name === 'string' && backedUp.has(name))
      )
    ),
    createdAt: card.createdAt,
  }));
  // 设置（城市 / 定位坐标 / 外观）：v1 备份丢掉它，恢复后日光弧线和主题偏好就没了。
  const allSettings: Record<string, string> = {};
  for (const key of [
    CITY_SETTING_KEY,
    LOCATION_MODE_KEY,
    LATITUDE_KEY,
    LONGITUDE_KEY,
    THEME_MODE_KEY,
  ]) {
    const value = getSetting(key);
    if (value !== null) {
      allSettings[key] = value;
    }
  }

  const manifest: BackupManifest = {
    version: BACKUP_VERSION,
    createdAt: Date.now(),
    cards: backupCards,
    photos,
    settings: allSettings,
  };

  // 4. 流式写盘：先写「文件头 + 清单」，再逐张照片从磁盘读出来追加。
  //    全程内存里只有一张照片的字节，不再有一份「整包」副本。
  const { header } = encodeBackupHeader(manifest);
  const fileName = `${BACKUP_FILE_PREFIX}${timestampForFileName(new Date())}${BACKUP_FILE_SUFFIX}`;
  const target = new File(Paths.cache, fileName);
  const handle = target.open(FileMode.Truncate);
  try {
    handle.writeBytes(header);
    for (const name of names) {
      const bytes = await new File(dir, name).bytes();
      handle.writeBytes(bytes);
    }
  } finally {
    handle.close();
  }
  const targetUri = target.uri;

  // 5. 交系统分享。
  //    **不删这个临时文件**：Android 上分享方是把 cache 里的文件通过
  //    FileProvider 暴露给接收方的，删早了接收方可能读到空文件。
  //    cache 目录由系统自己回收。
  await Sharing.shareAsync(targetUri, {
    mimeType: 'application/octet-stream',
    dialogTitle: '导出备份',
  });

  return { uri: targetUri, cardCount: cards.length, photoCount: photoMeta.size };
}

/** 导入结果。`restored` 是新写入库的卡片数，`skipped` 是本机已有而跳过的卡片数。 */
export interface ImportBackupResult {
  restored: number;
  skipped: number;
  photoCount: number;
}

/**
 * 导入失败时抛出的错误。
 *
 * 消息里必须写清「已经恢复了多少张、其余没有写入」——用户最怕的是
 * 「不知道到底恢复了没有」，宁可告诉他坏了一半，也不能让他猜。
 */
function restoreError(reason: string, restored: number): Error {
  return new Error(`恢复备份失败：已恢复 ${restored} 张卡片，其余未写入。原因：${reason}`);
}

/** 备份里合法的模板名。清单是外部输入，模板名不认识时不能硬塞进 Card。 */
const TEMPLATE_NAMES: readonly TemplateName[] = ['minimal', 'dark', 'polaroid'];

/**
 * 把备份里的模板名换成当前 App 认识的模板。
 *
 * 备份可能来自别的版本（那时多了一种模板），也可能被手改过。
 * 不认识就退回 'minimal'：卡片能正常渲染，比整个恢复失败好。
 */
function resolveTemplate(template: string): TemplateName {
  return (TEMPLATE_NAMES as readonly string[]).includes(template)
    ? (template as TemplateName)
    : 'minimal';
}

/**
 * 为一个照片文件名找落盘位置。
 *
 * - 本机没有同名文件 → 直接用这个名字写（这正是「恢复成功的关键」：
 *   卡片里的路径必须与照片文件名逐字对应）。
 * - 本机有同名且**内容相同** → 复用已有文件，不重复写一份。
 * - 本机有同名但**内容不同** → 改名避让（`<base>-imported-<rand><ext>`），
 *   并让调用方同步改写卡片的 `photoPaths`。
 */
async function resolvePhotoTarget(
  dir: Directory,
  name: string,
  bytes: Uint8Array
): Promise<{ finalName: string; shouldWrite: boolean }> {
  const existing = new File(dir, name);
  if (!existing.exists) {
    return { finalName: name, shouldWrite: true };
  }
  try {
    const current = await existing.bytes();
    if (bytesEqual(current, bytes)) {
      return { finalName: name, shouldWrite: false };
    }
  } catch {
    // 读不出来就当内容不同：宁可多写一份，也不能覆盖掉本机已有的照片。
  }
  const { base, ext } = splitName(name);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = `${base}-imported-${randomSuffix()}${ext}`;
    if (!new File(dir, candidate).exists) {
      return { finalName: candidate, shouldWrite: true };
    }
  }
  throw new Error(`无法为照片 ${name} 找到可用的文件名`);
}

/**
 * 从备份恢复数据。
 *
 * 语义是**合并导入**（不是覆盖式恢复）：按卡片 id 去重，本机已有同 id 的卡片
 * 会被跳过并计入 `skipped`，绝不被覆盖。覆盖式恢复一旦解析错就是二次数据丢失，
 * 这个代价不值得冒。
 */
export async function importBackup(): Promise<ImportBackupResult> {
  // 启动清扫可能还在跑：先等就绪门控，再全程持有与 sweep 互斥的忙锁。
  // 5s 兜底超时后门控不再可靠（清扫可能仍在运行），此时必须靠锁兜底；
  // 锁覆盖「写照片 + 写卡片」整段，杜绝恢复出空白卡片（数据1 / 低15）。
  await whenPhotosReady()
  if (hasPhotosReadyTimedOut()) {
    console.warn('恢复备份：启动清扫可能仍在进行，已进入互斥等待');
  }

  return withPhotosBusyLock(() => importBackupLocked())
}

/** 实际恢复逻辑：调用方已持有与启动清扫互斥的忙锁。 */
async function importBackupLocked(): Promise<ImportBackupResult> {
  // 1. 选文件。用户取消**不算错误**，返回全 0。
  const picked = await File.pickFileAsync({ mimeTypes: BACKUP_MIME_TYPES });
  if (picked.canceled || !picked.result) {
    return { restored: 0, skipped: 0, photoCount: 0 };
  }

  // 2. 读字节 + 校验。任何一项不过就整体放弃，此时还没有写过任何文件。
  const bytes = await picked.result.bytes();
  let decoded: { manifest: BackupManifest; photos: Map<string, Uint8Array> };
  try {
    decoded = decodeBackup(bytes);
  } catch (error) {
    // 校验失败 = 这个文件不是我们能读的备份。明确告诉用户「一个数据都没导入」，
    // 别让他猜是不是已经导入了一半。
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`恢复备份失败：文件校验不通过，没有导入任何数据。原因：${reason}`);
  }
  const { manifest, photos } = decoded;

  // v2 备份带 settings：恢复所有设置（城市 / 定位坐标 / 外观）。
  // 老备份缺新键时按默认 city 模式走；v1 没有 settings 字段则保留本机设置。
  if (manifest.settings) {
    // 老 v2 备份只有 city，没有 locationMode：显式写回 'city'，
    // 否则本机残留的 gps 模式/坐标会继续生效，与「按默认 city 分支走」不符。
    const settings =
      manifest.settings[LOCATION_MODE_KEY] === undefined
        ? { ...manifest.settings, [LOCATION_MODE_KEY]: 'city' }
        : manifest.settings;
    // 同理，老 v2 备份没有 themeMode：显式写回 'system'，
    // 避免本机残留的锁定外观盖过「默认跟随系统」。
    const withTheme =
      settings[THEME_MODE_KEY] === undefined
        ? { ...settings, [THEME_MODE_KEY]: 'system' }
        : settings;
    for (const [key, value] of Object.entries(withTheme)) {
      try {
        setSetting(key, value);
      } catch {
        // 单个设置写失败不该让整次卡片恢复回滚：设置可重选，卡片不可再生。
      }
    }
  }

  // 3. 决定要恢复哪些卡片：按 id 合并，本机已有的跳过。
  const existingIds = new Set(listCards().map((card) => card.id));
  const seenBackupIds = new Set<string>();
  const toRestore: BackupCardEntry[] = [];
  let skipped = 0;
  for (const card of manifest.cards) {
    if (existingIds.has(card.id) || seenBackupIds.has(card.id)) {
      skipped += 1;
      continue;
    }
    seenBackupIds.add(card.id);
    toRestore.push(card);
  }

  if (toRestore.length === 0) {
    // 没有新卡片要恢复：不写照片（写了也是孤儿文件），直接返回。
    return { restored: 0, skipped, photoCount: 0 };
  }

  // 4. 只恢复「要恢复的卡片」引用到的照片。
  const neededNames: string[] = [];
  const neededSeen = new Set<string>();
  for (const card of toRestore) {
    for (const name of card.photoPaths) {
      // 备份是外部输入：文件名里带路径分隔符就能把文件写到 photos/ 外面。
      // 这一步在任何写盘动作**之前**做完，不安全就整体放弃。
      if (!isSafePhotoName(name)) {
        throw restoreError(`备份里有不安全的照片文件名：${name}`, 0);
      }
      if (!neededSeen.has(name)) {
        neededSeen.add(name);
        neededNames.push(name);
      }
    }
  }

  const dir = ensurePhotosDir();
  /** 备份里的文件名 → 本机实际落盘的文件名。 */
  const finalNames = new Map<string, string>();
  /** 本次新写出去的文件（回滚时删掉它们）。 */
  const writtenFiles: File[] = [];
  /** 本次写进库的卡片 id（回滚时删掉这些行）。 */
  const savedCardIds: string[] = [];

  /** 回滚：尽量把已经写出去的东西撤掉。 */
  const rollback = (): void => {
    for (const id of savedCardIds) {
      try {
        deleteCard(id);
      } catch {
        // 撤不掉就留着：这一行是完整的一张卡片，比半张卡片安全。
      }
    }
    for (const file of writtenFiles) {
      try {
        if (file.exists) {
          file.delete();
        }
      } catch {
        // 删不掉就留着：启动清扫会把它当孤儿回收。
      }
    }
  };

  /** 回滚之后还留在库里的卡片数（回滚失败时可能 > 0）。 */
  const countRemainingCards = (): number => {
    let remaining = 0;
    for (const id of savedCardIds) {
      try {
        if (getCard(id)) {
          remaining += 1;
        }
      } catch {
        // 查不到就当没有。
      }
    }
    return remaining;
  };

  try {
    // 5. 写照片文件。
    for (const name of neededNames) {
      const photoBytes = photos.get(name);
      if (!photoBytes) {
        // 清单里提到但照片区没有这张照片：decodeBackup 已经保证过
        // 字节总数一致，这里是防御性分支（照片名对不上）。
        continue;
      }
      const target = await resolvePhotoTarget(dir, name, photoBytes);
      finalNames.set(name, target.finalName);
      if (!target.shouldWrite) {
        continue;
      }
      const file = new File(dir, target.finalName);
      await file.write(photoBytes);
      writtenFiles.push(file);
      // 落盘后补缩略图（备份只含原图）：复用「缺缩略图才补生成」的同一条路径。
      await ensureThumbnailForRestoredPhoto(file.uri);
    }

    // 6. 写库：全部放进一次事务（由 saveCards 保证），中途失败整体回滚。
    const cardsToSave: Card[] = [];
    for (const backupCard of toRestore) {
      const photoPaths = backupCard.photoPaths
        .map((name) => finalNames.get(name))
        .filter((name): name is string => Boolean(name))
        .map((name) => new File(dir, name).uri);
      const card: Card = {
        id: backupCard.id,
        date: backupCard.date,
        weather: backupCard.weather,
        mood: backupCard.mood,
        location: backupCard.location,
        caption: backupCard.caption,
        template: resolveTemplate(backupCard.template),
        photoPaths,
        createdAt: backupCard.createdAt,
      };
      cardsToSave.push(card);
      savedCardIds.push(card.id);
    }
    saveCards(cardsToSave);
  } catch (error) {
    rollback();
    const reason = error instanceof Error ? error.message : String(error);
    // 回滚可能不干净（删文件失败等），所以这里报的是**实际还在库里**的卡片数，
    // 而不是「0」：宁可说「还剩 1 张没撤干净」，也不能让用户以为全撤了。
    throw restoreError(reason, countRemainingCards());
  }

  return { restored: toRestore.length, skipped, photoCount: finalNames.size };
}
