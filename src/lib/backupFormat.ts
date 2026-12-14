/**
 * 备份文件的二进制格式（纯函数，零依赖）。
 *
 * 为什么单独一个模块：这个文件格式是「跨设备、跨版本」的数据契约，
 * 会被写盘、被别的机器读、被未来的版本读。它必须**没有依赖**：
 * 不能 import expo-*（vitest 是 node 环境，装不上原生模块），
 * 也不能 import react-native。
 * 所以这里自己实现了 UTF-8 编解码，不依赖全局的 TextEncoder/TextDecoder
 * （Hermes 与 node 都有，但手写一份更可控、也更好测）。
 *
 * ---------------- 文件布局 ----------------
 *
 *   偏移            长度        内容
 *   ------------    --------    ----------------------------------------------
 *   0               4 字节      魔数 `'SCBK'`（ASCII，逐字节 0x53 0x43 0x42 0x4B）
 *   4               4 字节      version，uint32 **小端**
 *   8               4 字节      manifestLength，uint32 **小端**
 *   12              manifestLength 字节   manifest JSON（UTF-8）
 *   12+manifestLength  ...      照片字节区：各照片**原始字节**依次拼接
 *
 * 也就是说：`照片字节区起点 = 12 + manifestLength`。
 *
 * manifest 是一个 JSON 对象，结构见 `BackupManifest`：
 *   - `version`：与文件头的 version 一致（现在都是 1）
 *   - `createdAt`：导出时间（epoch 毫秒）
 *   - `cards[]`：卡片条目，字段与 `src/types.ts` 的 `Card` 对齐；
 *     **photoPaths 存的是照片文件名**（不是完整 uri），跨设备才能还原
 *   - `photos[]`：照片条目 `{ name, offset, length }`
 *
 * `photos[].offset` 是**照片字节区内的偏移**（相对照片区起点，不是相对文件起点），
 * `length` 是这张照片的字节数。照片按 `photos[]` 的顺序依次排列，
 * 所以正常情况下 `photos[i].offset` = 前面所有照片 length 之和。
 *
 * ---------------- 未来版本怎么读 ----------------
 *
 * - 文件头的 `version` 是**格式版本**：读到的版本不认识就整体拒绝，
 *   绝不「尽力解析」——备份是用户唯一的数据副本，猜错比拒绝更糟。
 * - manifest 里再放一个 `version`，它描述的是**数据内容版本**（比如卡片字段增删）。
 *   将来加字段时：manifest 的新字段给默认值，旧版本读到缺失字段就走兼容分支；
 *   而文件头 version 一旦 +1，老版本 App 就会明确拒绝这个文件（提示用户升级 App）。
 * - 照片区不做任何压缩/加密，字节是原始 jpg。缩略图不备份（可再生）。
 */

/** 魔数：ASCII `'SCBK'`。 */
export const BACKUP_MAGIC = 'SCBK';

/** 备份格式版本。文件头与 manifest 里的 version 都用这个值。 */
export const BACKUP_VERSION = 1;

/** 文件头长度：魔数 4 + version 4 + manifestLength 4。 */
export const HEADER_SIZE = 12;

/** 备份里的一张照片。 */
export interface BackupPhotoEntry {
  /** 照片文件名（不含目录），例如 `h-0123456789abcdef-abc123.jpg`。 */
  name: string;
  /** 在**照片字节区内**的起始偏移。 */
  offset: number;
  /** 字节数。 */
  length: number;
}

/** 备份里的一张卡片。字段与 `src/types.ts` 的 `Card` 对齐。 */
export interface BackupCardEntry {
  id: string;
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: string;
  /** **照片文件名**列表（不含目录、不是 uri）。恢复时用当前 `photosDir()` 重新拼 uri。 */
  photoPaths: string[];
  createdAt: number;
}

/** 备份文件的清单部分（文件头之后、照片区之前的那段 JSON）。 */
export interface BackupManifest {
  version: number;
  createdAt: number;
  cards: BackupCardEntry[];
  photos: BackupPhotoEntry[];
}

/* ---------------- UTF-8 编解码（自带实现，不依赖全局 TextEncoder/TextDecoder） ---------------- */

function encodeUtf8(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    // 代理对：把高/低代理合成一个码点，否则 emoji 会被拆成两个乱码字符。
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes: Uint8Array): string {
  const parts: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    let code: number;
    let size: number;
    if (b0 < 0x80) {
      code = b0;
      size = 1;
    } else if ((b0 & 0xe0) === 0xc0) {
      code = b0 & 0x1f;
      size = 2;
    } else if ((b0 & 0xf0) === 0xe0) {
      code = b0 & 0x0f;
      size = 3;
    } else if ((b0 & 0xf8) === 0xf0) {
      code = b0 & 0x07;
      size = 4;
    } else {
      throw new Error('备份清单不是合法的 UTF-8 文本');
    }
    if (i + size > bytes.length) {
      throw new Error('备份清单不是合法的 UTF-8 文本');
    }
    for (let k = 1; k < size; k += 1) {
      const bk = bytes[i + k];
      if ((bk & 0xc0) !== 0x80) {
        throw new Error('备份清单不是合法的 UTF-8 文本');
      }
      code = (code << 6) | (bk & 0x3f);
    }
    // 过长编码（overlong）与代理区码点都判为非法：它们是「被截断/被篡改」的典型特征。
    if (
      (size === 2 && code < 0x80) ||
      (size === 3 && code < 0x800) ||
      (size === 4 && code < 0x10000) ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      throw new Error('备份清单不是合法的 UTF-8 文本');
    }
    if (code < 0x800) {
      parts.push(String.fromCharCode(code));
    } else if (code < 0x10000) {
      // BMP 内的码点直接就是一个 UTF-16 码元，不能再拆成代理对
      // （拆了就会变成「𔸀」这种明显不对的字符）。
      parts.push(String.fromCharCode(code));
    } else {
      // 真正需要代理对的只有 U+10000 以上的码点。
      const v = code - 0x10000;
      parts.push(String.fromCharCode(0xd800 | (v >> 10), 0xdc00 | (v & 0x3ff)));
    }
    i += size;
  }
  return parts.join('');
}

/* ---------------- 头部读写 ---------------- */

function writeUint32LE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

function readUint32LE(source: Uint8Array, offset: number): number {
  return (
    (source[offset] |
      (source[offset + 1] << 8) |
      (source[offset + 2] << 16) |
      (source[offset + 3] << 24)) >>>
    0
  );
}

function magicBytes(): Uint8Array {
  const out = new Uint8Array(BACKUP_MAGIC.length);
  for (let i = 0; i < BACKUP_MAGIC.length; i += 1) {
    out[i] = BACKUP_MAGIC.charCodeAt(i);
  }
  return out;
}

/* ---------------- 清单结构校验 ---------------- */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`备份清单结构不合法：${field} 必须是字符串`);
  }
  return value;
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`备份清单结构不合法：${field} 必须是数字`);
  }
  return value;
}

function parseCards(raw: unknown): BackupCardEntry[] {
  if (!Array.isArray(raw)) {
    throw new Error('备份清单结构不合法：cards 必须是数组');
  }
  return raw.map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`备份清单结构不合法：cards[${index}] 不是对象`);
    }
    const photoPaths = item.photoPaths;
    if (!Array.isArray(photoPaths) || photoPaths.some((p) => typeof p !== 'string')) {
      throw new Error(`备份清单结构不合法：cards[${index}].photoPaths 必须是字符串数组`);
    }
    return {
      id: requireString(item.id, `cards[${index}].id`),
      date: requireString(item.date, `cards[${index}].date`),
      weather: requireString(item.weather, `cards[${index}].weather`),
      mood: requireString(item.mood, `cards[${index}].mood`),
      location: requireString(item.location, `cards[${index}].location`),
      caption: requireString(item.caption, `cards[${index}].caption`),
      template: requireString(item.template, `cards[${index}].template`),
      photoPaths: photoPaths as string[],
      createdAt: requireNumber(item.createdAt, `cards[${index}].createdAt`),
    };
  });
}

function parsePhotos(raw: unknown): BackupPhotoEntry[] {
  if (!Array.isArray(raw)) {
    throw new Error('备份清单结构不合法：photos 必须是数组');
  }
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`备份清单结构不合法：photos[${index}] 不是对象`);
    }
    const offset = requireNumber(item.offset, `photos[${index}].offset`);
    const length = requireNumber(item.length, `photos[${index}].length`);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error(`备份清单结构不合法：photos[${index}].offset 必须是非负整数`);
    }
    if (!Number.isInteger(length) || length < 0) {
      throw new Error(`备份清单结构不合法：photos[${index}].length 必须是非负整数`);
    }
    const name = requireString(item.name, `photos[${index}].name`);
    if (seen.has(name)) {
      throw new Error(`备份清单结构不合法：photos[${index}].name 重复`);
    }
    seen.add(name);
    return { name, offset, length };
  });
}

/* ---------------- 编解码 ---------------- */

/**
 * 把清单 + 照片字节编码成一个备份文件。
 *
 * `manifest.photos` 是**照片清单的权威来源**（决定顺序），
 * `photoBytes` 是**字节的权威来源**（键 = 文件名）。
 * 两边不一致时抛错而不是静默丢弃——备份是用户唯一的数据副本，
 * 少备份一张照片比导出失败严重得多。
 *
 * 输出的 manifest 里 `photos[].offset/length` 由本函数重算：
 * 调用方传进来的 offset 只是占位，保证写出去的文件自洽。
 */
export function encodeBackup(
  manifest: BackupManifest,
  photoBytes: Map<string, Uint8Array>
): Uint8Array {
  if (manifest.version !== BACKUP_VERSION) {
    throw new Error(`备份版本 ${manifest.version} 不受支持（当前只支持 ${BACKUP_VERSION}）`);
  }

  const seen = new Set<string>();
  const entries: BackupPhotoEntry[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  for (const photo of manifest.photos) {
    if (seen.has(photo.name)) {
      throw new Error(`备份照片列表里有重复文件名：${photo.name}`);
    }
    seen.add(photo.name);
    const bytes = photoBytes.get(photo.name);
    if (!bytes) {
      throw new Error(`备份缺少照片字节：${photo.name}`);
    }
    entries.push({ name: photo.name, offset, length: bytes.length });
    chunks.push(bytes);
    offset += bytes.length;
  }
  for (const key of photoBytes.keys()) {
    if (!seen.has(key)) {
      throw new Error(`备份照片字节与照片清单不一致：多出 ${key}`);
    }
  }

  const fullManifest: BackupManifest = {
    version: BACKUP_VERSION,
    createdAt: manifest.createdAt,
    cards: manifest.cards,
    photos: entries,
  };
  const manifestBytes = encodeUtf8(JSON.stringify(fullManifest));

  const output = new Uint8Array(HEADER_SIZE + manifestBytes.length + offset);
  output.set(magicBytes(), 0);
  writeUint32LE(output, 4, BACKUP_VERSION);
  writeUint32LE(output, 8, manifestBytes.length);
  output.set(manifestBytes, HEADER_SIZE);
  let cursor = HEADER_SIZE + manifestBytes.length;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

/**
 * 解析备份文件。**任何一项校验不过都抛错，绝不返回半截数据**：
 * 导入端要靠这一点做到「校验不过就整体放弃、不写任何文件」。
 */
export function decodeBackup(bytes: Uint8Array): {
  manifest: BackupManifest;
  photos: Map<string, Uint8Array>;
} {
  if (bytes.length < HEADER_SIZE) {
    throw new Error('备份文件不完整：连文件头都不够');
  }
  const magic = magicBytes();
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic[i]) {
      throw new Error('不是有效的备份文件：魔数不匹配');
    }
  }
  const version = readUint32LE(bytes, 4);
  if (version !== BACKUP_VERSION) {
    throw new Error(`备份版本 ${version} 不受支持（当前只支持 ${BACKUP_VERSION}）`);
  }
  const manifestLength = readUint32LE(bytes, 8);
  if (manifestLength > bytes.length - HEADER_SIZE) {
    throw new Error('备份清单长度越界：文件可能被截断');
  }

  const manifestBytes = bytes.subarray(HEADER_SIZE, HEADER_SIZE + manifestLength);
  const manifestText = decodeUtf8(manifestBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestText);
  } catch {
    throw new Error('备份清单无法解析：不是合法的 JSON');
  }
  if (!isPlainObject(parsed)) {
    throw new Error('备份清单结构不合法：顶层必须是对象');
  }
  const manifestVersion = requireNumber(parsed.version, 'version');
  if (manifestVersion !== BACKUP_VERSION) {
    throw new Error(`备份清单版本 ${manifestVersion} 不受支持（当前只支持 ${BACKUP_VERSION}）`);
  }
  const createdAt = requireNumber(parsed.createdAt, 'createdAt');
  const cards = parseCards(parsed.cards);
  const photos = parsePhotos(parsed.photos);

  const photoRegion = bytes.subarray(HEADER_SIZE + manifestLength);
  let declaredTotal = 0;
  for (const photo of photos) {
    if (photo.offset + photo.length > photoRegion.length) {
      throw new Error(`照片 ${photo.name} 的字节长度与备份清单不符`);
    }
    declaredTotal += photo.length;
  }
  // 严格相等：多出或少掉字节都说明文件被截断/被篡改/版本不兼容。
  if (declaredTotal !== photoRegion.length) {
    throw new Error('备份照片区的字节数与清单声明的总长度不符');
  }
  // 偏移必须首尾相接、不重叠、不留缝：写出来的文件一定是这个形状，
  // 读到的不是就说明这份备份不是本格式写出来的（或被改过）。
  const sorted = [...photos].sort((a, b) => a.offset - b.offset);
  let cursor = 0;
  for (const photo of sorted) {
    if (photo.offset !== cursor) {
      throw new Error(`照片 ${photo.name} 的偏移与上一张对不上：备份文件可能已损坏`);
    }
    cursor += photo.length;
  }

  const photoMap = new Map<string, Uint8Array>();
  for (const photo of photos) {
    photoMap.set(photo.name, photoRegion.slice(photo.offset, photo.offset + photo.length));
  }

  return {
    manifest: { version: manifestVersion, createdAt, cards, photos },
    photos: photoMap,
  };
}
