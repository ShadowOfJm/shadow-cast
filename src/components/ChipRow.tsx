import { memo, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'

export interface ChipRowProps {
  options: string[]
  /** 当前选中项，空串表示未选 */
  value: string
  onChange: (v: string) => void
}

/**
 * 通用胶囊选择行，天气和心情共用。
 * 标题由调用方渲染（这个组件不知道自己是天气还是心情）。
 */
export const ChipRow = memo(function ChipRow({ options, value, onChange }: ChipRowProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  return (
    <View style={styles.row}>
      {options.map((option) => {
        const active = value === option
        return (
          <Pressable key={option} style={[styles.chip, active && styles.chipActive]} onPress={() => onChange(option)}>
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option}</Text>
          </Pressable>
        )
      })}
    </View>
  )
})

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    // 6 不在 4 的倍数刻度上，取 xs+2 保持原胶囊高度
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  chipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  chipText: {
    color: colors.ink,
  },
  chipTextActive: {
    color: colors.onInk,
  },
  })
}
