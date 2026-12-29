import { memo, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { TEMPLATES } from '../templates'
import type { TemplateName } from '../types'
import { radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'
import { SectionTitle } from './SectionTitle'

export interface TemplatePickerProps {
  value: TemplateName
  onChange: (t: TemplateName) => void
}

/** 模板三选一。选项来自 templates.ts，这里不重复维护文案。 */
export const TemplatePicker = memo(function TemplatePicker({ value, onChange }: TemplatePickerProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  return (
    <>
      <SectionTitle>模板</SectionTitle>
      <View style={styles.row}>
        {TEMPLATES.map((t) => {
          const active = value === t.name
          return (
            <Pressable key={t.name} style={[styles.btn, active && styles.btnActive]} onPress={() => onChange(t.name)}>
              <Text style={[styles.text, active && styles.textActive]}>{t.label}</Text>
            </Pressable>
          )
        })}
      </View>
    </>
  )
})

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  row: {
    flexDirection: 'row',
    marginTop: spacing.sm,
  },
  btn: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    // 原值 10，theme 刻度上没有 10
    borderRadius: radius.md - 2,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    alignItems: 'center',
  },
  btnActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  text: {
    color: colors.ink,
  },
  textActive: {
    color: colors.onInk,
  },
  })
}
