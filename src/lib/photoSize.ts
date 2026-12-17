/**
 * 照片缩放尺寸的纯计算（零依赖）。
 *
 * 原来 `computeTargetSize` / `computeThumbSize` 写在 `src/photo.ts` 里，
 * 而那个模块依赖 react-native / expo-image-manipulator——vitest 跑在 node 环境，
 * 一 import 就会去解析 RN 的 Flow 入口直接语法错，于是这两个最该有测试的纯函数
 * 反而覆盖不到。抽到这里后零依赖，测试不需要任何 mock；
 * `photo.ts` 从本模块 import，公开 API 与调用点不变。
 */

/** 原图长边上限：再大就压缩到这个尺寸，避免一张 4000px 图占满解码内存。 */
export const MAX_EDGE = 1600;
/** 列表缩略图长边：history 的格子是 64dp，256px 在 3x 屏上还有余量。 */
export const THUMB_MAX_EDGE = 256;

/** 把长边缩到 `maxEdge`，短边按比例四舍五入；本来就没超就原样返回。 */
function scaleToMaxEdge(
  width: number,
  height: number,
  maxEdge: number,
  minEdge: number
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width, height };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(minEdge, Math.round(width * scale)),
    height: Math.max(minEdge, Math.round(height * scale)),
  };
}

/** 原图压缩目标尺寸：长边不超过 `MAX_EDGE`，不放大。 */
export function computeTargetSize(
  width: number,
  height: number
): { width: number; height: number } {
  // 原图缩放不设 1 的下限：传入尺寸本就是正整数，只有缩略图才需要防 0。
  return scaleToMaxEdge(width, height, MAX_EDGE, 0);
}

/**
 * 缩略图目标尺寸：长边不超过 `THUMB_MAX_EDGE`，且两边至少 1px
 * （`Math.round` 在极端长宽比下会把短边压成 0，ImageManipulator 会拒绝 0 尺寸）。
 */
export function computeThumbSize(
  width: number,
  height: number
): { width: number; height: number } {
  return scaleToMaxEdge(width, height, THUMB_MAX_EDGE, 1);
}
