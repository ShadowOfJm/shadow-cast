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

/**
 * 备份格式版本。文件头与 manifest 里的 version 都用这个值。
 *
 * v2 相对 v1：manifest 增加 `settings`（城市），照片条目增加 `checksum`
 * （逐照片 SHA-256）。`decodeBackup` 仍接受 v1（缺字段走兼容分支），
 * 但 v1 的 App 读到 v2 文件会明确拒绝并提示升级。
 */
export const BACKUP_VERSION = 2;
/** 仍能读取的旧格式版本（缺 settings/checksum 时走兼容分支）。 */
export const MIN_SUPPORTED_BACKUP_VERSION = 1;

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
  /**
   * 这张照片原始字节的 SHA-256（小写十六进制，64 字符）。
   * v1 备份没有这个字段，读取时按「无校验和」兼容处理。
   */
  checksum?: string;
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
  /**
   * 全局设置（`settings` 表的键值对，目前是城市或定位坐标
   * `locationMode` / `latitude` / `longitude`）。
   * v1 备份没有这个字段，恢复时保留本机设置、不覆盖。
   */
  settings?: Record<string, string>;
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

/*
 * 纯 TypeScript SHA-256（零依赖）。
 *
 * 为什么不在导出时直接用 `File.digest('SHA-256')` 就完事：导入校验时只有
 * 解码出来的字节，没有 File 对象；而这个文件格式的硬约束是零运行时依赖，
 * 不能 import node:crypto（vitest 是 node 环境，但 App 里是 Hermes）。
 * 所以编解码两端都用这一份实现，保证同一份字节算出同一个校验和。
 */
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
  0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
  0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
  0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
  0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
];

/** 计算字节数组的 SHA-256，返回小写十六进制（64 字符）。 */
export function sha256Hex(bytes: Uint8Array): string {
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
    0x5be0cd19,
  ];
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 9 + 63) >> 6) << 6);
  const data = new Uint8Array(paddedLength);
  data.set(bytes);
  data[bytes.length] = 0x80;
  // 长度字段是 64 bit 大端；JS 数字只保留低 32 bit 的高位部分（照片远小于 2^32 bit）。
  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const w = new Uint32Array(64);
  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(block + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((n) => n.toString(16).padStart(8, '0')).join('');
}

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
    // 校验和必须是 64 位小写十六进制；v1 缺失时是 undefined，走兼容分支。
    const checksum =
      item.checksum === undefined
        ? undefined
        : requireString(item.checksum, `photos[${index}].checksum`);
    if (checksum !== undefined && !/^[0-9a-f]{64}$/.test(checksum)) {
      throw new Error(`备份清单结构不合法：photos[${index}].checksum 必须是 SHA-256 十六进制`);
    }
    // 校验和是 v2 新增字段；缺失（v1 备份）走兼容分支，不强制要求。
    return { name, offset, length, checksum };
  });
}

function parseSettings(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) {
    // v1 备份没有 settings 字段：兼容分支，返回 undefined（恢复时保留本机设置）。
    return undefined;
  }
  if (!isPlainObject(raw)) {
    throw new Error('备份清单结构不合法：settings 必须是对象');
  }
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    settings[key] = requireString(value, `settings.${key}`);
  }
  return settings;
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
  const seen = new Set<string>();
  const photos: BackupPhotoEntry[] = [];
  const chunks: Uint8Array[] = [];
  for (const photo of manifest.photos) {
    if (seen.has(photo.name)) {
      throw new Error(`备份照片列表里有重复文件名：${photo.name}`);
    }
    seen.add(photo.name);
    const bytes = photoBytes.get(photo.name);
    if (!bytes) {
      throw new Error(`备份缺少照片字节：${photo.name}`);
    }
    photos.push({
      name: photo.name,
      offset: 0, // 占位；encodeBackupHeader 统一重算
      length: bytes.length,
      checksum: sha256Hex(bytes),
    });
    chunks.push(bytes);
  }
  for (const key of photoBytes.keys()) {
    if (!seen.has(key)) {
      throw new Error(`备份照片字节与照片清单不一致：多出 ${key}`);
    }
  }

  // 文件头与清单的校验、序列化、offset 重算全部复用流式入口，
  // 两条导出路径（整包 / 流式）不会再各写一份而慢慢漂移。
  const { header } = encodeBackupHeader({ ...manifest, photos });
  const photoBytesLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(header.length + photoBytesLength);
  output.set(header, 0);
  let cursor = header.length;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

/**
 * 只编码「文件头 + 清单」，不含照片区。
 *
 * 流式导出用：先把这 12+manifestLength 字节写盘，再逐张照片追加字节。
 * 这样不再把整个备份包（可能是几百 MB）在内存里再拼一份。
 * `encodeBackup` 仍保留给测试/小包场景，两者共用同一套清单校验口径。
 */
export function encodeBackupHeader(
  manifest: BackupManifest
): { header: Uint8Array; entries: BackupPhotoEntry[] } {
  if (manifest.version !== BACKUP_VERSION) {
    throw new Error(`备份版本 ${manifest.version} 不受支持（当前只支持 ${BACKUP_VERSION}）`);
  }
  const seen = new Set<string>();
  const entries: BackupPhotoEntry[] = [];
  for (const photo of manifest.photos) {
    if (seen.has(photo.name)) {
      throw new Error(`备份照片列表里有重复文件名：${photo.name}`);
    }
    seen.add(photo.name);
    if (!Number.isInteger(photo.length) || photo.length < 0) {
      throw new Error(`备份照片 ${photo.name} 的长度非法`);
    }
    entries.push({
      name: photo.name,
      offset: 0,
      length: photo.length,
      checksum: photo.checksum,
    });
  }
  const fullManifest: BackupManifest = {
    version: BACKUP_VERSION,
    createdAt: manifest.createdAt,
    cards: manifest.cards,
    photos: entries,
    settings: manifest.settings,
  };
  // 必须先重算 offset 再序列化：entries 里传进来的 offset 只是占位 0，
  // 若先 stringify 就把 0 写进了文件头，解码时除第一张外全部偏移对不上。
  let cursor = 0;
  for (const entry of entries) {
    entry.offset = cursor;
    cursor += entry.length;
  }
  const manifestBytes = encodeUtf8(JSON.stringify(fullManifest));
  const header = new Uint8Array(HEADER_SIZE + manifestBytes.length);
  header.set(magicBytes(), 0);
  writeUint32LE(header, 4, BACKUP_VERSION);
  writeUint32LE(header, 8, manifestBytes.length);
  header.set(manifestBytes, HEADER_SIZE);

  return { header, entries };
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
  if (version < MIN_SUPPORTED_BACKUP_VERSION || version > BACKUP_VERSION) {
    throw new Error(
      `备份版本 ${version} 不受支持（当前支持 ${MIN_SUPPORTED_BACKUP_VERSION}-${BACKUP_VERSION}）`
    );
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
  if (manifestVersion < MIN_SUPPORTED_BACKUP_VERSION || manifestVersion > BACKUP_VERSION) {
    throw new Error(
      `备份清单版本 ${manifestVersion} 不受支持（当前支持 ${MIN_SUPPORTED_BACKUP_VERSION}-${BACKUP_VERSION}）`
    );
  }
  const createdAt = requireNumber(parsed.createdAt, 'createdAt');
  const cards = parseCards(parsed.cards);
  const photos = parsePhotos(parsed.photos);
  const settings = parseSettings(parsed.settings);

  const photoRegion = bytes.subarray(HEADER_SIZE + manifestLength);
  // 先校验偏移首尾相接、不重叠、不留缝：写出来的文件一定是这个形状，
  // 读到的不是就说明这份备份不是本格式写出来的（或被改过）。
  // 这一步必须在「总长度严格相等」之前，否则留缝但字节总数恰好吻合的坏文件
  // 会被误报成「总长度不符」，测试/排障都看不到真正的问题在偏移上。
  const sorted = [...photos].sort((a, b) => a.offset - b.offset);
  let cursor = 0;
  for (const photo of sorted) {
    if (photo.offset !== cursor) {
      throw new Error(`照片 ${photo.name} 的偏移与上一张对不上：备份文件可能已损坏`);
    }
    cursor += photo.length;
  }
  // 严格相等：多出或少掉字节都说明文件被截断/被篡改/版本不兼容。
  if (cursor !== photoRegion.length) {
    throw new Error('备份照片区的字节数与清单声明的总长度不符');
  }

  const photoMap = new Map<string, Uint8Array>();
  for (const photo of photos) {
    // 视图而非拷贝：整文件本来就是一次读进来的，再 slice() 复制一份会让导入
    // 峰值内存翻倍（每个照片字节存两遍）。照片只是被逐张写盘，不需要独立副本。
    const view = photoRegion.subarray(photo.offset, photo.offset + photo.length);
    if (photo.checksum !== undefined && sha256Hex(view) !== photo.checksum) {
      throw new Error(`照片 ${photo.name} 的校验和不符：字节可能已损坏`);
    }
    photoMap.set(photo.name, view);
  }

  return {
    manifest: { version: manifestVersion, createdAt, cards, photos, settings },
    photos: photoMap,
  };
}
