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
import * as Sharing from 'expo-sharing';

import { deleteCard, getCard, listCards, saveCard } from './database';
import { photosDir } from './photosDir';
import { THUMB_SUFFIX } from './lib/photoPath';
import {
  BACKUP_VERSION,
  decodeBackup,
  encodeBackup,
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

/**
 * 备份里出现的文件名是否安全。
 *
 * 备份文件是**外部输入**（用户可能从别处拿了一个 .scbackup），文件名里如果带
 * `/` 或 `..`，拼出来的路径就会跑到 photos/ 外面去，把文件写到别的地方。
 * 所以只接受「一段普通文件名」。
 */
function isSafePhotoName(name: string): boolean {
  if (!name || name === '.' || name === '..') {
    return false;
  }
  return !name.includes('/') && !name.includes('\\') && !name.includes('\0');
}

/**
 * 取路径最后一段（文件名）。
 *
 * 与 `src/photo.ts` 的 `getFileName` 同一套口径：目录列举和卡片里存的路径
 * 判等时只看文件名，因为 `list()` 返回的 uri 与 `new File()` 拼出来的 uri
 * 在父路径规范化上可能不一致。
 *
 * 卡片里的 uri 是百分号编码过的（文件名含特殊字符时会编码），
 * 所以这里同时给出「原样」与「解码后」两个候选名，由调用方去目录里试。
 */
function fileNameCandidates(path: string): string[] {
  const raw = path.slice(path.lastIndexOf('/') + 1);
  try {
    const decoded = decodeURIComponent(raw);
    return decoded === raw ? [raw] : [decoded, raw];
  } catch {
    // 百分号编码坏了（不是合法的转义）：只能用原样。
    return [raw];
  }
}

/** 拆出「主名」与「扩展名」，用于生成改名避让后的文件名。 */
function splitName(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  // 点必须属于最后一段文件名才是扩展名（`a.b/c` 里的 `.b` 不是）。
  if (dot > 0) {
    return { base: name.slice(0, dot), ext: name.slice(dot) };
  }
  return { base: name, ext: '' };
}

/** 生成短随机串，用在改名避让的文件名里。 */
function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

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
  const cards = listCards();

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

  // 2. 读原始字节。读不到的（文件已丢失）跳过，不进备份。
  const photoBytes = new Map<string, Uint8Array>();
  for (const name of resolved.values()) {
    if (!name || photoBytes.has(name)) {
      continue;
    }
    try {
      const file = new File(dir, name);
      if (!file.exists) {
        continue;
      }
      photoBytes.set(name, await file.bytes());
    } catch {
      // 单张照片读不出来不该让整次导出失败：备份少一张图，
      // 好过用户点了导出却什么都没发生。
    }
  }

  // 3. 组清单。照片条目按文件名排序，保证同一批照片每次导出的字节序一致
  //    （便于比对两个备份文件）。
  const names = Array.from(photoBytes.keys()).sort();
  const photos: BackupPhotoEntry[] = names.map((name) => ({
    name,
    offset: 0,
    length: photoBytes.get(name)!.length,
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

  const manifest: BackupManifest = {
    version: BACKUP_VERSION,
    createdAt: Date.now(),
    cards: backupCards,
    photos,
  };

  // 4. 编码 + 写到 cache 目录。
  const bytes = encodeBackup(manifest, photoBytes);
  const fileName = `${BACKUP_FILE_PREFIX}${timestampForFileName(new Date())}${BACKUP_FILE_SUFFIX}`;
  const target = new File(Paths.cache, fileName);
  await target.write(bytes);

  // 5. 交系统分享。
  //    **不删这个临时文件**：Android 上分享方是把 cache 里的文件通过
  //    FileProvider 暴露给接收方的，删早了接收方可能读到空文件。
  //    cache 目录由系统自己回收。
  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/octet-stream',
    dialogTitle: '导出备份',
  });

  return { uri: target.uri, cardCount: cards.length, photoCount: photoBytes.size };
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

/** 字节是否完全相同。 */
function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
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
    }

    // 6. 写库（逐行写，不碰 .db 文件本身）。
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
      saveCard(card);
      savedCardIds.push(card.id);
    }
  } catch (error) {
    rollback();
    const reason = error instanceof Error ? error.message : String(error);
    // 回滚可能不干净（删文件失败等），所以这里报的是**实际还在库里**的卡片数，
    // 而不是「0」：宁可说「还剩 1 张没撤干净」，也不能让用户以为全撤了。
    throw restoreError(reason, countRemainingCards());
  }

  return { restored: toRestore.length, skipped, photoCount: finalNames.size };
}
