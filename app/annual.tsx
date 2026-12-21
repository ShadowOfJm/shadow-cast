import { useCallback, useMemo, useState } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { listCards } from '../src/database'
import { getDisplayPhotoPath } from '../src/photo'
import { computeAnnualStats } from '../src/lib/annualShadow'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'
import type { Card } from '../src/types'

/**
 * 年度影子书：把一年的卡片资产变成「年度仪式」的只读视图。
 *
 * 纯统计展示：读 `listCards()` → `computeAnnualStats()`，不写库、不碰 schema。
 * 年份可切换（卡片里出现过的年份 ∪ 当前年），切到没有卡片的年份显示空态。
 */

/** 从卡片里收集出现过的年份（含当前年），降序。 */
function collectYears(cards: Card[], nowYear: number): number[] {
  const years = new Set<number>([nowYear])
  for (const card of cards) {
    const y = Number(card.date.slice(0, 4))
    if (card.date.length >= 4 && !Number.isNaN(y)) years.add(y)
  }
  return [...years].sort((a, b) => b - a)
}

/** 统计条：标签 + 次数 + 占比条（宽度按最大值归一）。 */
function StatBar({ label, count, max, trailing }: { label: string; count: number; max: number; trailing?: React.ReactNode }) {
  const pct = max > 0 ? Math.max((count / max) * 100, count > 0 ? 6 : 0) : 0
  return (
    <View style={styles.statRow}>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.statTrack}>
        <View style={[styles.statFill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.statCount}>{count}</Text>
      {trailing}
    </View>
  )
}

export default function AnnualScreen() {
  const [cards, setCards] = useState<Card[]>([])
  const [year, setYear] = useState<number>(new Date().getFullYear())

  useFocusEffect(
    useCallback(() => {
      setCards(listCards())
    }, [])
  )

  const years = useMemo(() => collectYears(cards, new Date().getFullYear()), [cards])
  // 当前选中年不在可选列表里（比如清库后只剩别的年份）时夹回列表末尾可用项
  const safeYear = years.includes(year) ? year : years[0] ?? year
  const stats = useMemo(() => computeAnnualStats(cards, safeYear), [cards, safeYear])

  const onPrevYear = useCallback(() => {
    const i = years.indexOf(safeYear)
    if (i > 0) setYear(years[i - 1])
  }, [years, safeYear])
  const onNextYear = useCallback(() => {
    const i = years.indexOf(safeYear)
    if (i >= 0 && i < years.length - 1) setYear(years[i + 1])
  }, [years, safeYear])

  const maxWeather = stats.weatherRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxMood = stats.moodRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxLocation = stats.locationRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxMonth = Math.max(...stats.monthlyCounts, 0)

  // 精选缩略图：取这一年第一天的第一张卡的第一张照片（纯展示，不参与统计）
  const heroPhoto = useMemo(() => {
    const first = [...cards]
      .filter((c) => c.date.startsWith(`${safeYear}-`))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))[0]
    return first && first.photoPaths[0] ? getDisplayPhotoPath(first.photoPaths[0]) : null
  }, [cards, safeYear])

  if (stats.cardCount === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.yearBar}>
          <Text style={styles.yearText}>{safeYear} 年</Text>
        </View>
        <View style={styles.empty}>
          <MaterialCommunityIcons name="calendar-blank-outline" size={48} color={colors.border} />
          <Text style={styles.emptyText}>{safeYear} 年还没有影子</Text>
          <Text style={styles.emptyHint}>去新建一张卡片，年底再回来翻这本书</Text>
          <Pressable
            style={styles.emptyBtn}
            onPress={() => router.replace('/')}
            accessibilityLabel="去新建卡片"
          >
            <Text style={styles.emptyBtnText}>新建卡片</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* 年份切换 */}
      <View style={styles.yearBar}>
        <Pressable onPress={onPrevYear} hitSlop={8} accessibilityLabel={`${safeYear - 1} 年`} disabled={years.indexOf(safeYear) <= 0}>
          <MaterialCommunityIcons name="chevron-left" size={24} color={colors.muted} />
        </Pressable>
        <Text style={styles.yearText}>{safeYear} 年</Text>
        <Pressable onPress={onNextYear} hitSlop={8} accessibilityLabel={`${safeYear + 1} 年`} disabled={years.indexOf(safeYear) < 0 || years.indexOf(safeYear) >= years.length - 1}>
          <MaterialCommunityIcons name="chevron-right" size={24} color={colors.muted} />
        </Pressable>
      </View>

      {/* 封面：天数 + 精选照片 */}
      <View style={styles.hero}>
        {heroPhoto ? (
          <Image source={{ uri: heroPhoto }} style={styles.heroPhoto} resizeMode="cover" />
        ) : null}
        <View style={styles.heroOverlay}>
          <Text style={styles.heroKicker}>SHADOW CAST · 年度影子书</Text>
          <Text style={styles.heroDays}>{stats.activeDays}</Text>
          <Text style={styles.heroDaysLabel}>天有影子</Text>
          <Text style={styles.heroSub}>
            共 {stats.cardCount} 张卡片{stats.longestStreak > 0 ? ` · 最长连续 ${stats.longestStreak} 天` : ''}
          </Text>
        </View>
      </View>

      {/* 起止时间 */}
      <View style={styles.rangeRow}>
        <View style={styles.rangeItem}>
          <Text style={styles.rangeLabel}>第一张</Text>
          <Text style={styles.rangeValue}>{stats.firstDate ?? '—'}</Text>
        </View>
        <View style={styles.rangeDivider} />
        <View style={styles.rangeItem}>
          <Text style={styles.rangeLabel}>最后一张</Text>
          <Text style={styles.rangeValue}>{stats.lastDate ?? '—'}</Text>
        </View>
      </View>

      {/* 天气分布 */}
      {stats.weatherRows.length > 0 && (
        <Section title="天气分布">
          {stats.weatherRows.map((r) => (
            <StatBar
              key={r.label}
              label={`${r.emoji} ${r.label}`}
              count={r.count}
              max={maxWeather}
              trailing={<Text style={styles.statPct}>{Math.round((r.count / stats.cardCount) * 100)}%</Text>}
            />
          ))}
        </Section>
      )}

      {/* 心情分布 */}
      {stats.moodRows.length > 0 && (
        <Section title="心情分布">
          {stats.moodRows.map((r) => (
            <StatBar key={r.label} label={r.label} count={r.count} max={maxMood} />
          ))}
        </Section>
      )}

      {/* 影子落在哪 */}
      {stats.locationRows.length > 0 && (
        <Section title="影子落在哪">
          {stats.locationRows.map((r) => (
            <StatBar key={r.label} label={r.label} count={r.count} max={maxLocation} />
          ))}
        </Section>
      )}

      {/* 每月记录 */}
      <Section title="每月记录">
        <View style={styles.monthChart}>
          {stats.monthlyCounts.map((count, i) => (
            <View key={i} style={styles.monthCol}>
              <View style={styles.monthTrack}>
                <View
                  style={[
                    styles.monthBar,
                    { height: maxMonth > 0 ? Math.max((count / maxMonth) * 64, count > 0 ? 6 : 0) : 0 },
                  ]}
                />
              </View>
              <Text style={[styles.monthLabel, count === 0 && styles.monthLabelEmpty]}>
                {i + 1}月
              </Text>
            </View>
          ))}
        </View>
      </Section>
    </ScrollView>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  yearBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  yearText: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.ink,
    marginHorizontal: spacing.lg,
  },
  hero: {
    position: 'relative',
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.md,
    ...shadow.raised,
  },
  heroPhoto: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: colors.border,
  },
  heroOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(20,20,31,0.55)',
    padding: spacing.lg,
    justifyContent: 'flex-end',
  },
  heroKicker: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.lg,
    fontSize: fontSize.xs,
    letterSpacing: 2,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '600',
  },
  heroDays: {
    fontSize: 56,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 62,
  },
  heroDaysLabel: {
    fontSize: fontSize.md,
    color: 'rgba(255,255,255,0.9)',
    marginTop: spacing.xs,
  },
  heroSub: {
    fontSize: fontSize.sm,
    color: 'rgba(255,255,255,0.85)',
    marginTop: spacing.xs,
  },
  rangeRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    ...shadow.card,
  },
  rangeItem: {
    flex: 1,
    alignItems: 'center',
  },
  rangeLabel: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginBottom: spacing.xs,
  },
  rangeValue: {
    fontSize: fontSize.md,
    fontWeight: '600',
    color: colors.body,
  },
  rangeDivider: {
    width: 1,
    backgroundColor: colors.border,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    ...shadow.card,
  },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: spacing.md,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  statLabel: {
    width: 92,
    fontSize: fontSize.sm,
    color: colors.body,
  },
  statTrack: {
    flex: 1,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
    marginHorizontal: spacing.sm,
  },
  statFill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
  statCount: {
    width: 28,
    textAlign: 'right',
    fontSize: fontSize.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  statPct: {
    width: 44,
    textAlign: 'right',
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  monthChart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 84,
  },
  monthCol: {
    flex: 1,
    alignItems: 'center',
  },
  monthTrack: {
    height: 64,
    width: 12,
    justifyContent: 'flex-end',
  },
  monthBar: {
    width: '100%',
    borderRadius: 3,
    backgroundColor: colors.ink,
  },
  monthLabel: {
    marginTop: spacing.xs,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  monthLabelEmpty: {
    color: colors.border,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxl,
  },
  emptyText: {
    marginTop: spacing.md,
    fontSize: fontSize.lg,
    fontWeight: '600',
    color: colors.ink,
  },
  emptyHint: {
    marginTop: spacing.xs,
    fontSize: fontSize.sm,
    color: colors.muted,
    textAlign: 'center',
  },
  emptyBtn: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
  emptyBtnText: {
    color: colors.onInk,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
})
