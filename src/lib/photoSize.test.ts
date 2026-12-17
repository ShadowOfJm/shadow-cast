import { describe, expect, it } from 'vitest';

import { MAX_EDGE, THUMB_MAX_EDGE, computeTargetSize, computeThumbSize } from './photoSize';

/**
 * 照片缩放尺寸的用例。
 *
 * 这是从 `src/photo.ts` 抽出来的零依赖纯函数，决定「一张 4000px 原图压到多大」，
 * 直接关系解码内存（过大 OOM）与清晰度（过小糊图）。
 */

describe('computeTargetSize', () => {
  it('长边没超上限时原样返回（不放大）', () => {
    expect(computeTargetSize(1200, 800)).toEqual({ width: 1200, height: 800 });
    expect(computeTargetSize(MAX_EDGE, 900)).toEqual({ width: MAX_EDGE, height: 900 });
  });

  it('长边超上限时按比例缩到 MAX_EDGE', () => {
    expect(computeTargetSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    // 竖图：长边是高
    expect(computeTargetSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  });

  it('短边四舍五入', () => {
    const size = computeTargetSize(4032, 3024);
    expect(size.width).toBe(1600);
    // 3024 * 1600/4032 = 1200 exactly
    expect(size.height).toBe(1200);
  });
});

describe('computeThumbSize', () => {
  it('长边没超 256 时原样返回', () => {
    expect(computeThumbSize(200, 150)).toEqual({ width: 200, height: 150 });
  });

  it('长边超限时按比例缩到 THUMB_MAX_EDGE', () => {
    expect(computeThumbSize(1600, 1200)).toEqual({ width: 256, height: 192 });
  });

  it('极端长宽比下短边也不会被压成 0（至少 1px）', () => {
    // 10000x1 → 短边 round(1*256/10000)=0，必须兜到 1，否则 ImageManipulator 拒绝
    const size = computeThumbSize(10000, 1);
    expect(size.width).toBe(256);
    expect(size.height).toBeGreaterThanOrEqual(1);
    const flipped = computeThumbSize(1, 10000);
    expect(flipped.width).toBeGreaterThanOrEqual(1);
    expect(flipped.height).toBe(256);
  });

  it('常量与预期一致（与 photo.ts 里的旧值不漂移）', () => {
    expect(MAX_EDGE).toBe(1600);
    expect(THUMB_MAX_EDGE).toBe(256);
  });
});
