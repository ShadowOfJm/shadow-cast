/**
 * 照片路径的纯字符串推导。
 *
 * 为什么从 `src/photo.ts` 抽出来：`getThumbnailPath()` 是纯字符串函数，
 * 但它原先和 `react-native` / `expo-file-system` / `expo-image-manipulator`
 * 写在同一个模块里。批次 5 的 vitest 跑在 `environment: 'node'`，
 * 一 import `photo.ts` 就会去解析 `react-native/index.js`（RN 0.88 的入口是 Flow
 * 语法，node 侧的解析器直接语法错），于是这个「最该有测试」的函数反而测不了。
 *
 * 抽到这里后零依赖，测试不需要任何 mock；`photo.ts` 仍然
 * `export { getThumbnailPath }`，公开 API 与所有调用点都不变。
 *
 * **本文件的硬约束：零运行时依赖。**不许 import `react-native` / `expo-*`，
 * 否则 vitest（node 环境）在 import 阶段就炸。
 */

/**
 * 缩略图的文件名后缀。
 * 只有这一份定义：`photo.ts` 从这里 import，两边不会各写一份然后漂移。
 */
export const THUMB_SUFFIX = '.thumb.jpg';

/**
 * 孤儿照片的宽限期：先移进回收站（`photos/.trash/`），满 7 天才真删。
 *
 * 为什么要有这 7 天：孤儿判定本质是「猜」——库里某张卡片的 `photoPaths`
 * 解析失败、或者卡片刚导入还没落库，都会让一个**仍在使用**的文件被误判成孤儿。
 * 原来误判即删除，用户直接丢照片；改成「先进回收站、7 天后才真删」之后，
 * 即便判错，文件也有 7 天可捞（数据体检界面还能看到它）。
 *
 * 7 天是权衡：太短则用户来不及发现误删，太长则回收站长期占磁盘
 * （一张 1600px jpg 约 300–600KB，几十张也就几十 MB）。
 */
export const ORPHAN_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 解析库里存的 `photoPaths` 字段（JSON 数组）。
 *
 * 返回 `null` 表示「**未知**」，不是「空」：
 * - JSON 解析失败（字段被截断、被写坏、手工改过库）→ `null`
 * - JSON 合法但不是数组（存成对象 / 数字 / 字符串）→ `null`
 * - 数组里有非字符串元素 → `null`
 *
 * 为什么要区分「未知」和「空」：这两个值在「这张卡片引用了哪些照片文件」
 * 上是**完全相反**的意思。
 * - 空 = 这张卡片确定没有照片 → 那些没被任何卡片引用的文件就是真孤儿，可以回收。
 * - 未知 = 我们**不知道**它引用了什么 → 它的文件可能正被使用，
 *   此时把任何「看起来没人引用」的文件当孤儿删掉，就是在赌用户没点过那张卡。
 *
 * 所以宁可返回 `null`（保守保留）也不能返回 `[]`（激进回收）。
 *
 * 数组里有非字符串时同样判为未知：这种脏数据说明写库那一侧出过问题，
 * 而我们无法确定那些元素原本指的是哪些文件，按「部分已知」处理同样会误删。
 */
export function parsePhotoPathsRaw(raw: string): string[] | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  for (const item of parsed) {
    if (typeof item !== 'string') {
      return null;
    }
  }
  return parsed as string[];
}

/**
 * 取路径最后一段（文件名）。
 *
 * 目录列举和卡片里存的路径要判等时只看文件名：`list()` 返回的 uri 与
 * `new File()` 拼出来的 uri 在 scheme / 父路径规范化上可能不一致，
 * 而 photos/ 下的文件名是我们自己生成的（纯 ASCII 数字字母和 `-`），
 * 不会被百分号编码，文件名才是稳定且唯一的键。
 */
export function getFileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * 取路径最后一段（文件名）的候选写法。
 *
 * uri 里的文件名可能是百分号编码过的（`photo%20a.jpg`），而目录列举返回的
 * `entry.name` 是解码后的原样（`photo a.jpg`）。判等时必须两边都试，否则
 * 备份导出、孤儿清扫、体检和回收站还原会在同一个文件名上得出不同结论。
 *
 * 返回顺序：解码后的名字优先（磁盘上的真实名字通常是解码形式），
 * 解码失败或无需解码时退回原样。
 */
export function fileNameCandidates(path: string): string[] {
  const raw = getFileName(path);
  try {
    const decoded = decodeURIComponent(raw);
    return decoded === raw ? [raw] : [decoded, raw];
  } catch {
    // 百分号编码坏了（不是合法转义）：只能用原样。
    return [raw];
  }
}

/**
 * 目录项是不是「我们自己的保留目录」（`photos/.trash/`）。
 *
 * 为什么按「点开头」判断而不是精确匹配 `.trash`：
 * 我们生成的照片文件名永远不会以点开头（`<时间戳>-<随机>.jpg`），
 * 所以「点开头」等价于「这是目录、不是照片」，而它同时覆盖了将来可能新增的
 * 其它保留目录，不需要在多个地方各维护一份名字白名单。
 *
 * 少了这个判断，回收站里躺着的过期文件会被目录列举当成新的孤儿，
 * 刚进回收站的文件又被当成「没人引用的文件」再处理一遍——回收站会变成黑洞。
 */
export function isReservedEntryName(name: string): boolean {
  return name.startsWith('.');
}

/**
 * 回收站里的文件是不是已经过了宽限期（可以真删）。
 *
 * 判据是一个毫秒时间戳距今是否超过宽限期。
 *
 * 调用方传进来的时间戳是「这个文件进入回收站的时间」，而不是照片的创建时间——
 * 理由见 `makeTrashEntryName` / `parseTrashEntryName`。
 *
 * 时间戳读不出来（null / NaN）时返回 `false`，也就是**保留**：
 * 宁可多占一点磁盘，也不能因为读不到时间就把用户文件删了。
 * 时间戳在将来（时钟被改过）时同样落到 `false`，因为差值会是负数。
 */
export function isTrashExpired(enteredAt: number | null, now: number): boolean {
  if (enteredAt === null || !Number.isFinite(enteredAt)) {
    return false;
  }
  return now - enteredAt > ORPHAN_GRACE_MS;
}

/**
 * 回收站里的文件名格式：`t<进入回收站的毫秒时间戳>_<原文件名>`。
 *
 * **为什么要把时间戳编进文件名**：回收站的过期判断需要一个「它什么时候
 * 进回收站」的可靠来源。文件自己的 `File.lastModified` 是**照片的创建时间**
 * （移动文件不会改 mtime），不是进回收站的时间——一张 30 天前拍的照片今天
 * 变成孤儿，只看 mtime 的话它当场就被真删了，宽限期形同虚设。
 * 而 expo-file-system 没有「设置文件修改时间」的 API，
 * 所以唯一可靠的办法就是把进回收站的时间记在名字里。
 *
 * 格式选 `t<数字>_` 前缀而不是放在扩展名后面，是为了**保留原扩展名**：
 * `1733-abc.jpg` → `t1712345678901_1733-abc.jpg`，
 * 缩略图推导（`getThumbnailPath`）和备份读取都还能认出它是个 jpg。
 *
 * 下划线做分隔符：我们生成的照片文件名是 `<时间戳>-<随机>.jpg` /
 * `h-<指纹>-<随机>.jpg`，永远不含下划线，所以切分不会有歧义。
 */
export function makeTrashEntryName(originalName: string, enteredAt: number): string {
  return `t${enteredAt}_${originalName}`;
}

/**
 * 解析回收站里的文件名，还原「原文件名」与「进入回收站的时间」。
 *
 * 认不出来的名字（老版本移进来的、没有 `t<数字>_` 前缀）时：
 * `originalName` 原样返回，`enteredAt` 为 `null`——调用方此时退回用
 * `File.lastModified` 判断。
 */
export function parseTrashEntryName(name: string): {
  originalName: string;
  enteredAt: number | null;
} {
  const match = /^t(\d{10,})_(.*)$/.exec(name);
  if (!match) {
    return { originalName: name, enteredAt: null };
  }
  const enteredAt = Number(match[1]);
  if (!Number.isFinite(enteredAt) || match[2].length === 0) {
    return { originalName: name, enteredAt: null };
  }
  return { originalName: match[2], enteredAt };
}

/**
 * 从原图路径推导缩略图路径：同目录下把扩展名换成 `.thumb.jpg`。
 * `file:///…/1733-abc.jpg` → `file:///…/1733-abc.thumb.jpg`
 * 纯字符串推导，不碰文件系统，可以在渲染里直接调用。
 * 已经是缩略图路径时原样返回（幂等），避免被重复调用时叠出 `.thumb.thumb.jpg`。
 */
export function getThumbnailPath(originalPath: string): string {
  if (originalPath.endsWith(THUMB_SUFFIX)) {
    return originalPath;
  }
  const slash = originalPath.lastIndexOf('/');
  const dot = originalPath.lastIndexOf('.');
  // `dot > slash`：点必须属于最后一段文件名才是扩展名。
  // 否则 `file:///a.b/c` 里的 `.b` 会被误当扩展名，切出 `file:///a.thumb.jpg`。
  if (dot > slash) {
    return `${originalPath.slice(0, dot)}${THUMB_SUFFIX}`;
  }
  return `${originalPath}${THUMB_SUFFIX}`;
}
