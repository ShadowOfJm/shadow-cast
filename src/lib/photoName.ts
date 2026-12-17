/**
 * 照片文件名的安全校验与字节比较（纯函数，零依赖）。
 *
 * 原来这三个函数写在 `src/backup.ts` 里：备份模块依赖 expo-*，
 * vitest 跑在 node 环境无法直接加载，于是「备份里的文件名是否安全」
 * 这个最该有测试的函数反而覆盖不到。抽到这里后零依赖，可直接测。
 *
 * `backup.ts` 从本模块 import，公开行为不变。
 */

/**
 * 备份里出现的文件名是否安全。
 *
 * 备份文件是外部输入（用户可能从别处拿了一个 .scbackup），文件名里如果带
 * `/`、`..` 或 NUL，拼出来的路径就会跑到 photos/ 外面去，或截断成另一个文件。
 * 缩略图后缀的条目也不该被当作原图写回去（它可由原图再生）。
 */
export function isSafePhotoName(name: string): boolean {
  if (!name || name === '.' || name === '..') {
    return false;
  }
  if (name.startsWith('.') || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    return false;
  }
  return !name.endsWith('.thumb.jpg');
}

/** 拆出「主名」与「扩展名」，用于生成改名避让后的文件名。 */
export function splitName(name: string): { base: string; ext: string } {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  const dot = name.lastIndexOf('.');
  // 点必须属于最后一段文件名才是扩展名（`a.b/c` 里的 `.b` 不是）。
  if (dot > slash + 1 && dot > 0) {
    return { base: name.slice(0, dot), ext: name.slice(dot) };
  }
  return { base: name, ext: '' };
}

/** 字节是否完全相同。 */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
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
