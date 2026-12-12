import { memo } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, Text } from 'react-native'
import { colors, fontSize, spacing } from '../theme'

/** 表单分区标题。四个区块组件和编排层共用，保证字号/间距一致。 */
export const SectionTitle = memo(function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>
})

const styles = StyleSheet.create({
  title: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.ink,
    marginTop: spacing.lg,
  },
})
