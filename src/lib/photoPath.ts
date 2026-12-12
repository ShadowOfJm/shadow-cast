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
 */

/**
 * 缩略图的文件名后缀。
 * 只有这一份定义：`photo.ts` 从这里 import，两边不会各写一份然后漂移。
 */
export const THUMB_SUFFIX = '.thumb.jpg';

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
