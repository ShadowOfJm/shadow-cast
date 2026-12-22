/**
 * 把系统顶部 inset 翻译成容器 paddingTop。
 *
 * 放在不依赖 react-native 的纯模块里，vitest 的 node 环境也能直接测这条 seam。
 * 只吃 top，不碰 bottom / left / right，底部手势区继续由 TabBar 自己处理。
 */
export function topSafeAreaStyle(insetTop: number): { paddingTop: number } {
  return { paddingTop: insetTop }
}
