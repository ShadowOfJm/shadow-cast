import { describe, expect, it } from 'vitest';

import { CAPTION_MAX_LINES, fitCaption, measureCaptionLines } from './captionLayout';

/**
 * 短句折行计算的用例。
 *
 * 这块逻辑修的是 A2（>66 字被 `numberOfLines` 静默截断）。用例的重点不是
 * 「估算得多准」（字体度量本来就只能估），而是**估宽不估窄**：
 * 估窄会让真机多折一行、被 `numberOfLines` 截掉字，导出的 PNG 就是残句。
 */

/** 默认卡片内容宽度 */
const CONTENT_WIDTH = 296;
/** 与 CardView 里 CAPTION_FONT_STEPS 一致的两档字号 */
const FONT_STEPS = [
  { fontSize: 16, lineHeight: 24 },
  { fontSize: 14, lineHeight: 21 },
] as const;

describe('measureCaptionLines', () => {
  it('空短句占 1 行（不是 0 行）', () => {
    // 返回 0 会让卡片算出一块高度为 0 的文本区，版式会跳
    expect(measureCaptionLines('', CONTENT_WIDTH, 16)).toBe(1);
  });

  it('短句只占 1 行', () => {
    expect(measureCaptionLines('晚安', CONTENT_WIDTH, 16)).toBe(1);
  });

  it('汉字按满宽算：80 字在 296dp / 16px 下要 5 行', () => {
    // 296 - 16（预留 1 字宽） = 280 可用 → 每行 17 字 → 80 字 5 行
    expect(measureCaptionLines('影'.repeat(80), CONTENT_WIDTH, 16)).toBe(5);
  });

  it('ASCII 按 0.6 倍宽算，比汉字少占行', () => {
    const ascii = measureCaptionLines('a'.repeat(80), CONTENT_WIDTH, 16);
    const chinese = measureCaptionLines('影'.repeat(80), CONTENT_WIDTH, 16);
    expect(ascii).toBeLessThan(chinese);
    expect(ascii).toBe(3);
  });

  it('换行符强制换行', () => {
    expect(measureCaptionLines('a\nb', CONTENT_WIDTH, 16)).toBe(2);
    expect(measureCaptionLines('a\nb\nc', CONTENT_WIDTH, 16)).toBe(3);
  });

  it('换行符后重新开始计宽（不会把上一行的余量带过来）', () => {
    // 可用 280dp、每字 16dp → 一行 17 字。17 字 + 换行 + 1 字 = 2 行；
    // 若没在换行处重置 used，第二行会被判成「接在第一行后面」而多算一行。
    expect(measureCaptionLines(`${'影'.repeat(17)}\n影`, CONTENT_WIDTH, 16)).toBe(2);
    // 两段都各占 2 行的边界：17+1 字不变，18+1 字才变 3 行
    expect(measureCaptionLines(`${'影'.repeat(18)}\n影`, CONTENT_WIDTH, 16)).toBe(3);
  });

  it('预留字宽：可用宽度被吃满时会多折一行', () => {
    // 296 - 16（预留 1 字宽）= 280，每字 16dp → 正好排 17 字；
    // 第 18 字（288dp）超宽换行。这个阈值就是「估宽不估窄」的落点。
    expect(measureCaptionLines('影'.repeat(17), CONTENT_WIDTH, 16)).toBe(1);
    expect(measureCaptionLines('影'.repeat(18), CONTENT_WIDTH, 16)).toBe(2);
  });

  it('可用宽度非正时返回一个极大的行数（让调用方降档）', () => {
    // 不能返回 0 / 1：那样会被当成「排得下」，实际渲染时整段被截掉
    expect(measureCaptionLines('x', 10, 16)).toBe(Number.MAX_SAFE_INTEGER);
    expect(measureCaptionLines('x', 0, 16)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('字号越大占行越多', () => {
    const caption = '影'.repeat(40);
    expect(measureCaptionLines(caption, CONTENT_WIDTH, 20)).toBeGreaterThan(
      measureCaptionLines(caption, CONTENT_WIDTH, 14)
    );
  });
});

describe('fitCaption', () => {
  it('短句直接用最大字号，并多给一行余量', () => {
    // numberOfLines 只是上限、不会撑高卡片，多给一行能兜住估算与实际差半行
    const fit = fitCaption('hi', CONTENT_WIDTH, FONT_STEPS);
    expect(fit).toEqual({ fontSize: 16, lineHeight: 24, numberOfLines: 2 });
  });

  it('80 字在最大字号下排不下时降一档', () => {
    // 16px 要 5 行（上限也是 5），但这里验证的是「先试大字号」的选择顺序
    const fit = fitCaption('影'.repeat(80), 250, FONT_STEPS);
    expect(fit.fontSize).toBe(14);
  });

  it('最大字号刚好排得下时不降档', () => {
    const fit = fitCaption('影'.repeat(80), CONTENT_WIDTH, FONT_STEPS);
    expect(fit.fontSize).toBe(16);
    expect(fit.numberOfLines).toBe(CAPTION_MAX_LINES);
  });

  it('numberOfLines 永远不超过行数上限', () => {
    // 超过上限的行数没有意义：numberOfLines 就是用来截断的
    for (const width of [200, 240, 296, 400]) {
      for (const length of [0, 10, 40, 80]) {
        const fit = fitCaption('影'.repeat(length), width, FONT_STEPS);
        expect(fit.numberOfLines).toBeGreaterThanOrEqual(1);
        expect(fit.numberOfLines).toBeLessThanOrEqual(CAPTION_MAX_LINES);
      }
    }
  });

  it('极窄屏（最小字号仍排不完）退回最小字号 + 行数上限', () => {
    const fit = fitCaption('影'.repeat(80), 120, FONT_STEPS);
    expect(fit.fontSize).toBe(14);
    expect(fit.numberOfLines).toBe(CAPTION_MAX_LINES);
  });

  it('返回的字号 / 行高来自传入的档位（组件不写字面值）', () => {
    const custom = [{ fontSize: 22, lineHeight: 30 }];
    expect(fitCaption('hi', CONTENT_WIDTH, custom)).toEqual({
      fontSize: 22,
      lineHeight: 30,
      numberOfLines: 2,
    });
  });

  it('行数上限可以覆盖（历史页预览只要 2 行）', () => {
    const fit = fitCaption('影'.repeat(80), CONTENT_WIDTH, FONT_STEPS, 2);
    expect(fit.numberOfLines).toBe(2);
  });

  it('CAPTION_MAX_LINES 是 5（80 字在最窄卡片上的上限）', () => {
    expect(CAPTION_MAX_LINES).toBe(5);
  });
});
