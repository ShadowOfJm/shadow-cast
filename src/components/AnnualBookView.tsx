import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors, ThemeShadows } from '../theme'
import type { AnnualShadowStats } from '../lib/annualShadow'

/**
 * 年度影子书的可视内容。
 *
 * 页面预览和「保存到相册 / 分享」的离屏导出副本共用这一份版式，
 * 避免两处样式漂移导致「看到的和导出的不是同一本书」。
 *
 * 组件本身只读 stats 与 heroPhoto：年份切换、导出按钮都是页面级交互，
 * 通过可选 props 插进来；导出副本不传这些交互，只呈现同一份年度书内容。
 */
export interface AnnualBookViewProps {
  stats: AnnualShadowStats
  /** 封面精选缩略图路径（由调用方用 getDisplayPhotoPath 取好），无照片时为 null */
  heroPhoto: string | null
  onPrevYear?: () => void
  onNextYear?: () => void
  canPrevYear?: boolean
  canNextYear?: boolean
  /** 页面级操作栏（保存 / 分享按钮），插在年份栏与封面之间；导出副本不传 */
  toolbar?: ReactNode
  /**
   * 导出前确认封面图片已解码，否则 captureRef 会截到空白框。
   * 只有离屏导出副本传这个回调，页面预览不传就没有额外开销。
   */
  onReadyChange?: (ready: boolean) => void
}

export function AnnualBookView({
  stats,
  heroPhoto,
  onPrevYear,
  onNextYear,
  canPrevYear = false,
  canNextYear = false,
  toolbar,
  onReadyChange,
}: AnnualBookViewProps) {
  const { colors, shadow } = useTheme()
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow])
  const maxWeather = stats.weatherRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxMood = stats.moodRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxLocation = stats.locationRows.reduce((m, r) => Math.max(m, r.count), 0)
  const maxMonth = Math.max(...stats.monthlyCounts, 0)

  // 封面只有一张图，onLoad 与 onError 任一触发即视为解码阶段结束；
  // 没有图时直接就绪，避免导出按钮被永久禁用。
  const [imagesReady, setImagesReady] = useState(heroPhoto === null)
  const loaded = useRef(false)
  useEffect(() => {
    loaded.current = false
    setImagesReady(heroPhoto === null)
  }, [heroPhoto])

  const onImageLoaded = useCallback(() => {
    if (loaded.current) return
    loaded.current = true
    setImagesReady(true)
  }, [])

  useEffect(() => {
    onReadyChange?.(imagesReady)
  }, [imagesReady, onReadyChange])

  return (
    <View style={styles.book}>
      {/* 年份切换：左右箭头槽位固定宽，导出副本不渲染箭头但年份位置不变 */}
      <View style={styles.yearBar}>
        <View style={styles.yearArrowSlot}>
          {onPrevYear ? (
            <Pressable
              onPress={onPrevYear}
              hitSlop={8}
              accessibilityLabel={`${stats.year - 1} 年`}
              disabled={!canPrevYear}
            >
              <MaterialCommunityIcons name="chevron-left" size={24} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.yearText}>{stats.year} 年</Text>
        <View style={styles.yearArrowSlot}>
          {onNextYear ? (
            <Pressable
              onPress={onNextYear}
              hitSlop={8}
              accessibilityLabel={`${stats.year + 1} 年`}
              disabled={!canNextYear}
            >
              <MaterialCommunityIcons name="chevron-right" size={24} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {toolbar}

      {/* 封面：天数 + 精选照片 */}
      <View style={styles.hero}>
        {heroPhoto ? (
          <Image
            source={{ uri: heroPhoto }}
            style={styles.heroPhoto}
            resizeMode="cover"
            onLoad={onImageLoaded}
            onError={onImageLoaded}
          />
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
        <Section title="天气分布" styles={styles}>
          {stats.weatherRows.map((r) => (
            <StatBar
              key={r.label}
              label={`${r.emoji} ${r.label}`}
              count={r.count}
              max={maxWeather}
              trailing={<Text style={styles.statPct}>{Math.round((r.count / stats.cardCount) * 100)}%</Text>}
              styles={styles}
            />
          ))}
        </Section>
      )}

      {/* 心情分布 */}
      {stats.moodRows.length > 0 && (
        <Section title="心情分布" styles={styles}>
          {stats.moodRows.map((r) => (
            <StatBar key={r.label} label={r.label} count={r.count} max={maxMood} styles={styles} />
          ))}
        </Section>
      )}

      {/* 影子落在哪 */}
      {stats.locationRows.length > 0 && (
        <Section title="影子落在哪" styles={styles}>
          {stats.locationRows.map((r) => (
            <StatBar key={r.label} label={r.label} count={r.count} max={maxLocation} styles={styles} />
          ))}
        </Section>
      )}

      {/* 每月记录 */}
      <Section title="每月记录" styles={styles}>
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
    </View>
  )
}

type BookStyles = ReturnType<typeof makeStyles>

function Section({ title, children, styles }: { title: string; children: ReactNode; styles: BookStyles }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  )
}

function StatBar({
  label,
  count,
  max,
  trailing,
  styles,
}: {
  label: string
  count: number
  max: number
  trailing?: ReactNode
  styles: BookStyles
}) {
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

function makeStyles(colors: ThemeColors, shadow: ThemeShadows) {
  return StyleSheet.create({
  book: {
    backgroundColor: colors.canvas,
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  yearBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  yearArrowSlot: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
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
  })
}
