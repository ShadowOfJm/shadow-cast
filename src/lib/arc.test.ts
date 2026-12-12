import { describe, expect, it } from 'vitest';

import { buildSunArc } from './arc';

/**
 * 日光弧线几何的用例。
 *
 * 弧线画错在真机上只是「看起来怪」，很难描述成 bug 报告，所以这里锁死
 * 几个关键不变量：坐标不能跑到容器外、高度必须由短半轴反推（不能写死）、
 * 白昼越长弧越宽越高、夜间不画太阳点。
 */

/** 默认卡片的内容宽度（320dp 卡片减左右各 12dp 内边距），arc.ts 的基准宽度 */
const CONTENT_WIDTH = 296;

describe('buildSunArc', () => {
  it('长白昼的弧顶不被容器切掉：所有点都在 [0, height] 内', () => {
    // 第一版把高度写死 26dp，白昼 900 分钟时弧顶 y = -20，圆点画到容器外。
    // 现在高度由 ry + 端点半径 + 太阳半径反推。
    const arc = buildSunArc({
      width: CONTENT_WIDTH,
      daylightMinutes: 900,
      progress: 0.5,
      isDaytime: true,
    })!;
    for (const dot of arc.dots) {
      expect(dot.y).toBeGreaterThanOrEqual(0);
      expect(dot.y).toBeLessThanOrEqual(arc.height);
      expect(dot.x).toBeGreaterThanOrEqual(0);
      expect(dot.x).toBeLessThanOrEqual(arc.width);
    }
    expect(arc.sun!.y).toBeGreaterThanOrEqual(0);
    expect(arc.sun!.y).toBeLessThanOrEqual(arc.height);
  });

  it('白昼越长，弧线越宽越高', () => {
    // 验收要求「12 月的北京弧线明显短于 6 月」，这条盯住跨度比例映射
    const winter = buildSunArc({
      width: CONTENT_WIDTH,
      daylightMinutes: 560,
      progress: 0.5,
      isDaytime: true,
    })!;
    const summer = buildSunArc({
      width: CONTENT_WIDTH,
      daylightMinutes: 900,
      progress: 0.5,
      isDaytime: true,
    })!;
    const span = (arc: typeof winter): number => arc.sunset.x - arc.sunrise.x;
    expect(span(summer)).toBeGreaterThan(span(winter));
    expect(summer.height).toBeGreaterThan(winter.height);
  });

  it('12 月与 6 月的跨度差足够肉眼可辨（不是几个像素）', () => {
    const winter = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 560, progress: 0.5, isDaytime: true })!;
    const summer = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    const winterSpan = winter.sunset.x - winter.sunrise.x;
    const summerSpan = summer.sunset.x - summer.sunrise.x;
    // 实际约 161px vs 257px；给 1.4 倍的下限，防止有人把映射改成「除 24 小时」
    expect(summerSpan / winterSpan).toBeGreaterThan(1.4);
  });

  it('白昼极短时仍保住最小跨度（不缩成一个点）', () => {
    // MIN_SPAN_RATIO = 0.42；低于下界后不再继续缩短
    const short = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 300, progress: 0.5, isDaytime: true })!;
    const atFloor = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 420, progress: 0.5, isDaytime: true })!;
    expect(short.sunset.x - short.sunrise.x).toBeCloseTo(atFloor.sunset.x - atFloor.sunrise.x, 10);
    expect(short.sunset.x - short.sunrise.x).toBeGreaterThan(CONTENT_WIDTH * 0.4);
  });

  it('白昼超过上界后不再继续拉宽（钳在最大跨度）', () => {
    const atCeiling = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 1020, progress: 0.5, isDaytime: true })!;
    const beyond = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 1400, progress: 0.5, isDaytime: true })!;
    expect(beyond.sunset.x).toBeCloseTo(atCeiling.sunset.x, 10);
    expect(beyond.height).toBeCloseTo(atCeiling.height, 10);
  });

  it('弧线左右对称，最高点在正中', () => {
    const arc = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    expect(arc.sunrise.x + arc.sunset.x).toBeCloseTo(CONTENT_WIDTH, 10);
    expect(arc.sunrise.y).toBeCloseTo(arc.sunset.y, 10);
    // 进度 0.5 的太阳点就在顶点
    expect(arc.sun!.x).toBeCloseTo(CONTENT_WIDTH / 2, 10);
    expect(arc.sun!.y).toBeCloseTo(Math.min(...arc.dots.map((d) => d.y)), 10);
  });

  it('日出端在左、日落端在右，两端都在底线上', () => {
    const arc = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    expect(arc.sunrise.x).toBeLessThan(arc.sunset.x);
    // 基线 y = height - 端点半径
    expect(arc.sunrise.y).toBeCloseTo(arc.height - arc.endpointRadius, 10);
  });

  it('夜间 sun 为 null（不把太阳点钉在端点上）', () => {
    const arc = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: false })!;
    expect(arc.sun).toBeNull();
    // 弧线本身还在，只是没有太阳点
    expect(arc.dots.length).toBeGreaterThan(0);
  });

  it('进度 0 / 1 时太阳点与两端重合', () => {
    const start = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0, isDaytime: true })!;
    expect(start.sun!.x).toBeCloseTo(start.sunrise.x, 10);
    expect(start.sun!.y).toBeCloseTo(start.sunrise.y, 10);
    const end = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 1, isDaytime: true })!;
    expect(end.sun!.x).toBeCloseTo(end.sunset.x, 10);
    expect(end.sun!.y).toBeCloseTo(end.sunset.y, 10);
  });

  it('进度超出 0~1 时被钳住，坐标不跑到弧线外', () => {
    const beyond = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 3, isDaytime: true })!;
    const end = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 1, isDaytime: true })!;
    expect(beyond.sun!.x).toBeCloseTo(end.sun!.x, 10);
    const negative = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: -2, isDaytime: true })!;
    const start = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0, isDaytime: true })!;
    expect(negative.sun!.x).toBeCloseTo(start.sun!.x, 10);
  });

  it('点数落在 7~29 之间，且随跨度增加而增加', () => {
    const narrow = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 560, progress: 0.5, isDaytime: true })!;
    const wide = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    expect(narrow.dots.length).toBeGreaterThanOrEqual(7);
    expect(wide.dots.length).toBeLessThanOrEqual(29);
    expect(wide.dots.length).toBeGreaterThan(narrow.dots.length);
  });

  it('所有尺寸按卡片宽度等比缩放（导出副本 540dp 卡片）', () => {
    // 导出副本内容宽度 540 - 24 = 516，宽度是预览的 1.74 倍
    const preview = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    const exportArc = buildSunArc({ width: 516, daylightMinutes: 900, progress: 0.5, isDaytime: true })!;
    const ratio = 516 / CONTENT_WIDTH;
    expect(exportArc.dotRadius).toBeCloseTo(preview.dotRadius * ratio, 10);
    expect(exportArc.endpointRadius).toBeCloseTo(preview.endpointRadius * ratio, 10);
    expect(exportArc.sunRadius).toBeCloseTo(preview.sunRadius * ratio, 10);
    expect(exportArc.height).toBeCloseTo(preview.height * ratio, 10);
  });

  it('宽度非法 / 白昼时长非法时返回 null（整条弧线不渲染）', () => {
    expect(buildSunArc({ width: 0, daylightMinutes: 900, progress: 0.5, isDaytime: true })).toBeNull();
    expect(buildSunArc({ width: -100, daylightMinutes: 900, progress: 0.5, isDaytime: true })).toBeNull();
    expect(buildSunArc({ width: Number.NaN, daylightMinutes: 900, progress: 0.5, isDaytime: true })).toBeNull();
    expect(buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 0, progress: 0.5, isDaytime: true })).toBeNull();
    expect(buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: -60, progress: 0.5, isDaytime: true })).toBeNull();
    expect(
      buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: Number.POSITIVE_INFINITY, progress: 0.5, isDaytime: true })
    ).toBeNull();
  });

  it('所有输出坐标都是有限数（NaN 会让圆点整个错位）', () => {
    const arc = buildSunArc({ width: CONTENT_WIDTH, daylightMinutes: 900, progress: 0.42, isDaytime: true })!;
    const numbers = [
      arc.width,
      arc.height,
      arc.dotRadius,
      arc.endpointRadius,
      arc.sunRadius,
      arc.sunrise.x,
      arc.sunrise.y,
      arc.sunset.x,
      arc.sunset.y,
      arc.sun!.x,
      arc.sun!.y,
      ...arc.dots.flatMap((d) => [d.x, d.y]),
    ];
    for (const value of numbers) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});
