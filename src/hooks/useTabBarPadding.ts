import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TAB_BAR_HEIGHT } from '../theme'

/**
 * 页面可滚动内容需要留出的底部空白 = 标签栏高度 + 系统手势条/Home 指示条。
 * 硬编码 paddingBottom 会在全面屏上被手势条盖住最后一行。
 */
export function useTabBarPadding(): number {
  const insets = useSafeAreaInsets()
  return TAB_BAR_HEIGHT + insets.bottom + 16
}
