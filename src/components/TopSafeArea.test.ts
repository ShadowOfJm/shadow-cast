import { describe, expect, it } from 'vitest';

import { topSafeAreaStyle } from './topSafeAreaStyle';

/**
 * TopSafeArea 的公开 seam：把系统顶部 inset 翻译成容器的 paddingTop。
 *
 * 这里只验行为，不碰组件内部：期望值来自字面量，不复用被测函数的算法。
 * 同时断言没有 bottom / left / right，防止有人顺手把底部手势区也塞进来，
 * 那会让三个 Tab 页在全面屏上多出一条空白。
 */
describe('topSafeAreaStyle', () => {
  it('把顶部 inset 原样变成 paddingTop，且不碰其他方向', () => {
    expect(topSafeAreaStyle(47)).toEqual({ paddingTop: 47 });
  });

  it('无状态栏 inset 时 paddingTop 为 0', () => {
    expect(topSafeAreaStyle(0)).toEqual({ paddingTop: 0 });
  });
});
