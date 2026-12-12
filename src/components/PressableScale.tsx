import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Animated, Pressable } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'

interface PressableScaleProps {
  onPress: () => void
  children: ReactNode
  /** 按下时缩放到的比例，1 表示不缩放 */
  activeScale?: number
  /** 按下时不透明度，1 表示不变 */
  activeOpacity?: number
  style?: StyleProp<ViewStyle>
  disabled?: boolean
  accessibilityLabel?: string
}

/**
 * 带按压反馈的可点区域。
 * RN 的 Pressable 默认没有任何视觉反馈，这个组件用 Animated 补上缩放+变暗。
 * 用 Animated.Value 而不是 state，避免每次按下都触发重渲染。
 */
export function PressableScale({
  onPress,
  children,
  activeScale = 0.96,
  activeOpacity = 0.85,
  style,
  disabled = false,
  accessibilityLabel,
}: PressableScaleProps) {
  const scale = useRef(new Animated.Value(1)).current
  const opacity = useRef(new Animated.Value(1)).current

  const animateTo = (toScale: number, toOpacity: number) => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: toScale,
        useNativeDriver: true,
        speed: 40,
        bounciness: 0,
      }),
      Animated.timing(opacity, {
        toValue: toOpacity,
        duration: 90,
        useNativeDriver: true,
      }),
    ]).start()
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => animateTo(activeScale, activeOpacity)}
      onPressOut={() => animateTo(1, 1)}
    >
      <Animated.View style={[style, { transform: [{ scale }], opacity }]}>{children}</Animated.View>
    </Pressable>
  )
}
