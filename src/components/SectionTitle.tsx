import { memo, useMemo } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, Text } from 'react-native'
import { fontSize, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'

/** 表单分区标题。四个区块组件和编排层共用，保证字号/间距一致。 */
export const SectionTitle = memo(function SectionTitle({ children }: { children: ReactNode }) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  return <Text style={styles.title}>{children}</Text>
})

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  title: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.ink,
    marginTop: spacing.lg,
  },
  })
}
