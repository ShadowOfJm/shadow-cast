/**
 * 卡片照片区的版式计算。
 *
 * 抽到 `src/lib/` 而不是留在 `CardView.tsx` 里，是为了让批次 5 的 vitest
 * 能在 node 环境直接 import 它跑用例：`CardView.tsx` 依赖 react-native，
 * node 下加载不了（RN 的入口是 Flow 语法）。这里零依赖、零副作用，
 * 只是纯算术，抽出来的成本为零，收益是这块「最容易算错又最难手测」的版式
 * 有了可回归的断言。
 */

/** 照片之间的间距（dp）。样式里的 `gap` 也用它，所以导出而不是各写一份。 */
export const PHOTO_GAP = 4;

/** 一行照片：几个格子、多高 */
export interface PhotoRow {
  count: number;
  height: number;
}

/**
 * 一行里每个格子的宽度。
 *
 * 减去 `(columns - 1)` 个间距而不是 `columns` 个：间距是格子之间的缝，
 * n 个格子只有 n-1 条缝。少减一条会让整行比容器宽出一个 gap，末格被挤出边界。
 */
export function cellWidth(contentWidth: number, columns: number): number {
  return (contentWidth - PHOTO_GAP * (columns - 1)) / columns;
}

/**
 * 版式随可用宽度和照片数量推导，不查固定高度表。
 * 5 张时上排 2 张大图、下排 3 张小图，避免每张都缩到 90dp 左右。
 *
 * 高度用 `Math.round` 取整：dp 可以有小数，但导出 PNG 时按像素比换算后
 * 小数会累积成亚像素缝隙，圆整一次让每行高度落在整数上。
 */
export function photoLayout(count: number, contentWidth: number): PhotoRow[] {
  if (count <= 0) return [];
  if (count === 1) {
    return [{ count: 1, height: Math.round(contentWidth * 0.72) }];
  }
  if (count === 2) {
    return [{ count: 2, height: Math.round(cellWidth(contentWidth, 2) * 0.95) }];
  }
  if (count === 3) {
    return [{ count: 3, height: Math.round(cellWidth(contentWidth, 3) * 1.12) }];
  }
  if (count === 4) {
    const height = Math.round(cellWidth(contentWidth, 2) * 0.78);
    return [
      { count: 2, height },
      { count: 2, height },
    ];
  }
  return [
    { count: 2, height: Math.round(cellWidth(contentWidth, 2) * 0.78) },
    { count: 3, height: Math.round(cellWidth(contentWidth, 3) * 1.08) },
  ];
}
