import { useMemo } from 'react'
import type { JSX } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { fontSize, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'

export interface FieldErrorProps {
  /** 错误文案。空 / undefined / null 时不渲染任何东西 */
  message?: string | null
}

/**
 * 字段下方的内联错误提示（红字）。
 *
 * 为什么不再用弹窗报「请选择天气」这类校验错误：弹窗会把用户从表单里打断，
 * 弹回来他还得重新找是哪个字段没填；内联红字直接落在对应控件下面，
 * 视线不用来回跳。
 *
 * 没有 message 时返回 null（而不是渲染一个空 View），
 * 这样它放进表单里不会凭空撑出间距。
 */
export function FieldError({ message }: FieldErrorProps): JSX.Element | null {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  if (!message) return null
  return (
    <View style={styles.wrap}>
      <Text style={styles.text}>{message}</Text>
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  wrap: {
    marginTop: spacing.xs,
  },
  text: {
    color: colors.danger,
    fontSize: fontSize.sm,
  },
  })
}
