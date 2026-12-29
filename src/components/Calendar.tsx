import { memo, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { buildMonthGrid, toLocalDateString } from '../lib/date'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'
import { SectionTitle } from './SectionTitle'

const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日']

export interface CalendarProps {
  /** 当前展示的月份，只需年月有意义（取该月任意一天） */
  month: Date
  /** 已选日期，'YYYY-MM-DD' */
  selectedDate: string
  onSelectDate: (d: string) => void
  onChangeMonth: (m: Date) => void
}

/**
 * 月份切换 + 星期头 + 日期格子。
 * 格子用普通 Pressable（不用 PressableScale）：一屏 42 个 Animated 实例太重。
 */
export const Calendar = memo(function Calendar({
  month,
  selectedDate,
  onSelectDate,
  onChangeMonth,
}: CalendarProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  // 网格只随月份变，选中日期/其他表单输入不触发重算
  const { year, month: monthIndex, rows } = useMemo(() => buildMonthGrid(month), [month])
  // 今天只算一次：原来每格都 new Date + sameDay 比一遍，一屏 42 格重复 42 次。
  // 日历页挂在前台不会跨天，按会话起点固定即可。
  const todayDateStr = useMemo(() => toLocalDateString(new Date()), [])
  // day → 'YYYY-MM-DD' 预建映射，格子渲染时只查表，不再每格 new Date + 格式化。
  const dayDateStrings = useMemo(() => {
    const map = new Map<number, string>()
    for (const row of rows) {
      for (const day of row) {
        if (day !== null) map.set(day, toLocalDateString(new Date(year, monthIndex, day)))
      }
    }
    return map
  }, [year, monthIndex, rows])

  const onPressDay = (day: number) => {
    const d = new Date(year, monthIndex, day)
    onSelectDate(toLocalDateString(d))
    // 原实现选中后还会把 calMonth 归一到该月 1 号，保留这个赋值以免行为上有任何差异
    onChangeMonth(new Date(d.getFullYear(), d.getMonth(), 1))
  }

  return (
    <>
      <SectionTitle>选择日期</SectionTitle>
      <View style={styles.header}>
        <Pressable style={styles.navBtn} onPress={() => onChangeMonth(new Date(year, monthIndex - 1, 1))}>
          <MaterialCommunityIcons name="chevron-left" size={20} color={colors.ink} />
        </Pressable>
        <Text style={styles.monthTitle}>
          {year}年{monthIndex + 1}月
        </Text>
        <Pressable style={styles.navBtn} onPress={() => onChangeMonth(new Date(year, monthIndex + 1, 1))}>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.ink} />
        </Pressable>
      </View>
      <View style={styles.weekRow}>
        {WEEK_HEADERS.map((h) => (
          <Text key={h} style={styles.weekCell}>
            {h}
          </Text>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri} style={styles.dayRow}>
          {row.map((day, di) => {
            if (day === null) return <View key={di} style={styles.dayCell} />
            const dateStr = dayDateStrings.get(day)!
            const selected = selectedDate === dateStr
            const isToday = dateStr === todayDateStr
            return (
              <Pressable
                key={di}
                style={[styles.dayCell, isToday && styles.dayCellToday, selected && styles.dayCellSelected]}
                onPress={() => onPressDay(day)}
              >
                <Text style={[styles.dayText, selected && styles.dayTextSelected]}>{day}</Text>
              </Pressable>
            )
          })}
        </View>
      ))}
    </>
  )
})

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  navBtn: {
    padding: spacing.xs,
  },
  monthTitle: {
    fontSize: fontSize.md,
    fontWeight: '600',
    color: colors.ink,
  },
  weekRow: {
    flexDirection: 'row',
    marginTop: spacing.xs,
  },
  weekCell: {
    flex: 1,
    textAlign: 'center',
    // 原值 12，theme 刻度上没有 12，用 xs+1 保住原字号
    fontSize: fontSize.xs + 1,
    color: colors.muted,
  },
  dayRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // 原值 6；1dp 发丝缝把相邻格子的选中底色隔开，不属间距刻度
    borderRadius: radius.sm - 2,
    margin: 1,
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.ink,
  },
  dayCellSelected: {
    backgroundColor: colors.ink,
  },
  dayText: {
    color: colors.ink,
  },
  dayTextSelected: {
    color: colors.onInk,
  },
  })
}
