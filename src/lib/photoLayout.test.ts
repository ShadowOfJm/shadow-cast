import { describe, expect, it } from 'vitest';

import { PHOTO_GAP, cellWidth, photoLayout } from './photoLayout';

/**
 * 卡片照片区版式的用例。
 *
 * 这些数值是从 `CardView.tsx` 里搬出来之前的**原实现**逐个跑出来对过的
 * （contentWidth = 296 / 320 / 480 × count = 0..5，25 个组合全等），
 * 所以这里的断言既锁住了行为，也能在有人「顺手调个比例」时立刻报红。
 *
 * contentWidth = 296 是默认卡片（320dp 宽、左右各 12dp 内边距）的真实取值，
 * 540 是导出副本（1080px / 2x）的取值——两个都必须测：
 * 导出走的是同一个函数，版式算错会直接烧进 PNG。
 */

/** 默认卡片：320dp 宽 - 2 × 12dp 内边距 */
const DEFAULT_CONTENT_WIDTH = 296;

describe('cellWidth', () => {
  it('减去 (columns - 1) 条缝，而不是 columns 条', () => {
    // 2 列：296 - 4 = 292，每格 146。若误减 2 条缝会得 144，整行比容器窄 4dp。
    expect(cellWidth(296, 2)).toBe(146);
    expect(cellWidth(296, 3)).toBe(96);
    expect(cellWidth(296, 1)).toBe(296);
  });

  it('间距常量是 4dp', () => {
    expect(PHOTO_GAP).toBe(4);
  });

  it('列宽 × 列数 + 间距总和恰好等于可用宽度', () => {
    // 版式不能溢出卡片，也不能留下右侧空隙（A1 修的正是「右侧空白」这类问题）
    for (const columns of [1, 2, 3]) {
      const total = cellWidth(DEFAULT_CONTENT_WIDTH, columns) * columns + PHOTO_GAP * (columns - 1);
      expect(total).toBeCloseTo(DEFAULT_CONTENT_WIDTH, 10);
    }
  });
});

describe('photoLayout', () => {
  it('0 张照片没有行', () => {
    expect(photoLayout(0, DEFAULT_CONTENT_WIDTH)).toEqual([]);
  });

  it('负数当作没有照片，不抛异常', () => {
    expect(photoLayout(-1, DEFAULT_CONTENT_WIDTH)).toEqual([]);
  });

  it('1 张：单行满宽，高度 = 宽度 × 0.72', () => {
    expect(photoLayout(1, DEFAULT_CONTENT_WIDTH)).toEqual([{ count: 1, height: 213 }]);
  });

  it('2 张：单行 2 格，高度 = 格宽 × 0.95', () => {
    // 格宽 146 → 138.7 → 四舍五入 139
    expect(photoLayout(2, DEFAULT_CONTENT_WIDTH)).toEqual([{ count: 2, height: 139 }]);
  });

  it('3 张：单行 3 格，高度 = 格宽 × 1.12', () => {
    // 格宽 96 → 107.52 → 108
    expect(photoLayout(3, DEFAULT_CONTENT_WIDTH)).toEqual([{ count: 3, height: 108 }]);
  });

  it('4 张：2 × 2 两行且两行等高', () => {
    const rows = photoLayout(4, DEFAULT_CONTENT_WIDTH);
    expect(rows).toEqual([
      { count: 2, height: 114 },
      { count: 2, height: 114 },
    ]);
    expect(rows[0].height).toBe(rows[1].height);
  });

  it('5 张：上排 2 张大图、下排 3 张小图', () => {
    expect(photoLayout(5, DEFAULT_CONTENT_WIDTH)).toEqual([
      { count: 2, height: 114 },
      { count: 3, height: 104 },
    ]);
  });

  it('超过 5 张按 5 张排（CardView 会先 slice 到 5，这里兜住越界）', () => {
    // 不能变成 6 张的版式或返回 undefined：照片数是上限 5，多传不该让版式崩
    expect(photoLayout(6, DEFAULT_CONTENT_WIDTH)).toEqual(photoLayout(5, DEFAULT_CONTENT_WIDTH));
  });

  it('每行的格子数之和 = 照片数', () => {
    for (let count = 1; count <= 5; count++) {
      const total = photoLayout(count, DEFAULT_CONTENT_WIDTH).reduce((sum, row) => sum + row.count, 0);
      expect(total).toBe(count);
    }
  });

  it('所有高度都是正整数', () => {
    // 高度是小数字符串时 RN 会当 dp 处理，但导出按像素比换算后小数会累积成亚像素缝隙
    for (let count = 1; count <= 5; count++) {
      for (const row of photoLayout(count, DEFAULT_CONTENT_WIDTH)) {
        expect(Number.isInteger(row.height)).toBe(true);
        expect(row.height).toBeGreaterThan(0);
      }
    }
  });

  it('版式随宽度等比放大（导出副本 1080px / 2x = 540dp 卡片）', () => {
    // 导出副本的内容宽度 = 540 - 24 = 516
    expect(photoLayout(1, 516)).toEqual([{ count: 1, height: 372 }]);
    expect(photoLayout(5, 516)).toEqual([
      { count: 2, height: 200 },
      { count: 3, height: 183 },
    ]);
  });

  it('更宽的容器给更高的行（单调性）', () => {
    const narrow = photoLayout(3, 240)[0].height;
    const wide = photoLayout(3, 480)[0].height;
    expect(wide).toBeGreaterThan(narrow);
  });
});
