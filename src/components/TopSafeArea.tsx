import type { JSX, ReactNode } from 'react'
import { StyleSheet, type StyleProp, View, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { topSafeAreaStyle } from './topSafeAreaStyle'

interface TopSafeAreaProps {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

/**
 * 无原生 header 的页面统一套这一层，避开状态栏 / 挖孔区域。
 *
 * style 放在 padding 前面：调用方就算传了 paddingTop，也覆盖不了安全区这条不变量；
 * 需要额外顶部间距时，请在 children 里自己加。
 */
export function TopSafeArea({ children, style }: TopSafeAreaProps): JSX.Element {
  const insets = useSafeAreaInsets()

  return (
    <View style={[styles.root, style, topSafeAreaStyle(insets.top)]}>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
})
