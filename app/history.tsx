import { memo, useCallback, useMemo, useState } from 'react'
import { Image, Pressable, SectionList, StyleSheet, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { listCards } from '../src/database'
import { deleteCardWithPhotos } from '../src/cardService'
import { getDisplayPhotoPath } from '../src/photo'
import { getStorageHealth } from '../src/storageHealth'
import { getTemplate } from '../src/templates'
import { formatDisplayDate, formatMonthLabel } from '../src/lib/date'
import { formatWeather } from '../src/lib/weather'
import { deleteCardConfirmText } from '../src/lib/feedback'
import { Dialog } from '../src/components/Dialog'
import { TabBar } from '../src/components/TabBar'
import { TopSafeArea } from '../src/components/TopSafeArea'
import { PressableScale } from '../src/components/PressableScale'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { fontSize, radius, spacing, useTheme } from '../src/theme'
import type { ThemeColors, ThemeShadows } from '../src/theme'
import type { Card } from '../src/types'

interface CardSection {
  /** 分组键，`YYYY-MM`，同时用作 SectionList 的 key */
  monthKey: string
  /** 分组标题，`2026 年 12 月` */
  title: string
  data: HistoryItem[]
}

/**
 * 列表行的数据。把日期/天气的格式化结果和缩略图 uri 在聚焦读库时一次性算好，
 * 而不是渲染每行时同步跑 `getDisplayPhotoPath`（内部一次 File.exists stat）。
 *
 * `missingPhotoIds` 聚焦时已经算好了哪些卡片缺图，这里顺手把缩略图路径也固定下来：
 * 缺图卡片给空 uri，有图卡片只解析一次。
 */
interface HistoryItem {
  card: Card
  displayDate: string
  displayWeather: string
  photoMissing: boolean
  thumbnailUri: string | null
}

/**
 * 把 `listCards()` 的结果按年月切段。
 *
 * 不排序：`listCards()` 已经是 `date DESC, createdAt DESC`，直接顺序切段就能
 * 保证组内有序、组间按月份倒序，不需要在这里再排一次（多排一次反而容易和
 * 数据库的排序规则漂移）。
 *
 * 分组键取 `card.date` 前 7 位（`YYYY-MM`）：数据库里存的就是定长 ISO 日期，
 * 直接切字符串比 new Date() 解析更快，也不会因为时区把月初的卡片挪到上个月。
 */
function groupByMonth(cards: Card[], missingPhotoIds: Set<string>): CardSection[] {
  const sections: CardSection[] = []
  for (const card of cards) {
    const photoMissing = missingPhotoIds.has(card.id)
    const item: HistoryItem = {
      card,
      displayDate: formatDisplayDate(card.date, 'list'),
      displayWeather: formatWeather(card.weather),
      photoMissing,
      // 缺图或没有照片的行不必探测缩略图；有图的才解析一次（聚焦时算好，行内不再 stat）。
      thumbnailUri:
        card.photoPaths[0] && !photoMissing ? getDisplayPhotoPath(card.photoPaths[0]) : null,
    }
    const monthKey = card.date.slice(0, 7)
    const last = sections[sections.length - 1]
    if (last && last.monthKey === monthKey) {
      last.data.push(item)
      continue
    }
    sections.push({ monthKey, title: formatMonthLabel(monthKey), data: [item] })
  }
  return sections
}

interface CardRowProps {
  item: HistoryItem
  onOpen: (id: string) => void
  onDelete: (card: Card) => void
}

/**
 * 单张卡片行。memo 化后，SectionList 重渲染（state 变化、别的行变化）不会
 * 把没变的行整列重画——每行只依赖自己的 item 和稳定的 onOpen 回调。
 */
const CardRow = memo(function CardRow({ item, onOpen, onDelete }: CardRowProps) {
  const { card, displayDate, displayWeather, photoMissing, thumbnailUri } = item
  const { colors, shadow } = useTheme()
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow])
  return (
    <View style={styles.card}>
      <View style={styles.rowWrap}>
        <PressableScale
          style={styles.row}
          activeScale={0.985}
          // 无障碍文案跟着可见日期走：可见文本已经是中文日期，
          // 读屏再念 ISO 串会让人以为这是两个不同的字段。
          accessibilityLabel={`${displayDate} 的卡片`}
          onPress={() => onOpen(card.id)}
        >
          <View style={styles.thumbBox}>
            <View style={styles.thumbClip}>
              {thumbnailUri ? (
                <Image source={{ uri: thumbnailUri }} style={styles.thumb} resizeMode="cover" />
              ) : null}
            </View>
          </View>
          <View style={styles.info}>
            {displayDate.length > 0 && <Text style={styles.date}>{displayDate}</Text>}
            {displayWeather.length > 0 && <Text style={styles.weather}>{displayWeather}</Text>}
            <Text style={styles.caption}>{card.caption}</Text>
            <View style={styles.templatePill}>
              <Text style={styles.templateLabel}>{getTemplate(card.template).label}</Text>
            </View>
            {photoMissing && (
              <View style={styles.missingPill}>
                <Text style={styles.missingPillText}>照片丢失</Text>
              </View>
            )}
          </View>
        </PressableScale>
      </View>
      <Pressable
        style={styles.deleteBtn}
        onPress={() => onDelete(card)}
        accessibilityRole="button"
        accessibilityLabel="删除卡片"
        hitSlop={8}
      >
        {({ pressed }) => (
          <MaterialCommunityIcons
            name="trash-can-outline"
            size={20}
            color={pressed ? colors.danger : colors.muted}
          />
        )}
      </Pressable>
    </View>
  )
})

export default function HistoryScreen() {
  const { colors, shadow } = useTheme()
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow])
  const [cards, setCards] = useState<Card[]>([])
  // 缺图卡片：库里有引用、磁盘上已经没有对应文件了。
  // 这些卡片照样显示正文，只在缩略图位置标「照片丢失」，不让它变成一片空白。
  const [missingPhotoIds, setMissingPhotoIds] = useState<Set<string>>(new Set())
  // 删除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<Card | null>(null)
  const bottomPadding = useTabBarPadding()

  // 用 useFocusEffect 而不是 useEffect：从详情页 / 编辑页返回时列表页不会重新挂载，
  // 只在挂载时读一次会一直显示旧内容（编辑完看不到改动）。
  // 回调用 useCallback 固定，依赖为空——读库不依赖任何外部值，
  // 所以每次聚焦只读一次，不会形成「读库 → setState → 重渲染 → 再读库」的循环。
  useFocusEffect(
    useCallback(() => {
      setCards(listCards())
      setMissingPhotoIds(new Set(getStorageHealth().missingPhotoCardIds))
    }, [])
  )

  const sections = useMemo(() => groupByMonth(cards, missingPhotoIds), [cards, missingPhotoIds])

  // 入口卡片上的年份：列表已按 date 倒序，第一张就是最新年份；空列表时退回当前年
  const latestYear = useMemo(
    () => (cards.length > 0 ? Number(cards[0].date.slice(0, 4)) : new Date().getFullYear()),
    [cards]
  )

  const keyExtractor = useCallback((item: HistoryItem) => item.card.id, [])
  const renderSectionHeader = useCallback(
    ({ section }: { section: CardSection }) => (
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{section.title}</Text>
      </View>
    ),
    []
  )
  const onOpenCard = useCallback((id: string) => router.push(`/card/${id}`), [])
  const onDeleteCard = useCallback((card: Card) => setDeleteTarget(card), [])
  const renderItem = useCallback(
    ({ item }: { item: HistoryItem }) => (
      <CardRow item={item} onOpen={onOpenCard} onDelete={onDeleteCard} />
    ),
    [onOpenCard, onDeleteCard]
  )

  return (
    <TopSafeArea style={styles.container}>
      {/* 年度影子书入口：统计这一年卡片资产，只读视图，从历史页一按就到 */}
      <PressableScale
        style={styles.annualEntry}
        activeScale={0.98}
        accessibilityLabel="查看年度影子书"
        onPress={() => router.push('/annual')}
      >
        <View style={styles.annualEntryLeft}>
          <MaterialCommunityIcons name="calendar-star-outline" size={20} color={colors.ink} />
          <View style={styles.annualEntryTexts}>
            <Text style={styles.annualEntryTitle}>年度影子书</Text>
            <Text style={styles.annualEntryHint}>
              {cards.length === 0
                ? '把一年的卡片变成一份年度报告'
                : `${latestYear} 年 · ${cards.length} 张卡片的年度报告`}
            </Text>
          </View>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
      </PressableScale>
      <SectionList
        sections={sections}
        keyExtractor={keyExtractor}
        // 组标题吸顶：卡片一多，滚到月中就看不见当前是几月了
        stickySectionHeadersEnabled
        renderSectionHeader={renderSectionHeader}
        renderItem={renderItem}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialCommunityIcons name="image-multiple-outline" size={48} color={colors.border} />
            <Text style={styles.emptyText}>还没有影子卡片，去新建一张吧</Text>
          </View>
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: bottomPadding },
          cards.length === 0 && styles.listEmpty,
        ]}
      />
      <TabBar activeKey="history" />
      <Dialog
        visible={deleteTarget !== null}
        title="删除卡片"
        message={
          deleteTarget
            ? deleteCardConfirmText(deleteTarget.photoPaths.length > 0)
            : undefined
        }
        actions={[
          { label: '取消', variant: 'plain' },
          {
            label: '删除',
            variant: 'danger',
            onPress: () => {
              const target = deleteTarget
              if (!target) return
              void (async () => {
                await deleteCardWithPhotos(target.id)
                setCards(listCards())
                setMissingPhotoIds(new Set(getStorageHealth().missingPhotoCardIds))
              })()
            },
          },
        ]}
        onRequestClose={() => setDeleteTarget(null)}
      />
    </TopSafeArea>
  )
}

function makeStyles(colors: ThemeColors, shadow: ThemeShadows) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  list: {
    padding: spacing.lg,
  },
  /** 空列表时撑满可用高度，让占位内容真正垂直居中 */
  listEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  sectionHeader: {
    // 吸顶标题要盖住下面滚过去的卡片，必须有不透明底色；
    // 用页面底色而不是白色，标题才像「分组」而不是「一张卡片」。
    backgroundColor: colors.canvas,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.body,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  /** PressableScale 的外层是 Pressable，没有 flex，用这层把可点区域撑满 */
  rowWrap: {
    flex: 1,
  },
  thumbBox: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  /** 图片单独裁圆角，徽章挂在 thumbBox 上才不会被裁掉 */
  thumbClip: {
    width: '100%',
    height: '100%',
    borderRadius: radius.md - 1,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  thumbPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.border,
  },
  /** 缺图卡片的占位：浅色底 + 居中提示文字 */
  thumbMissing: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
  },
  thumbMissingText: {
    fontSize: fontSize.xs,
    color: colors.danger,
    fontWeight: '600',
  },
  photoCount: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
    minWidth: 18,
    height: 18,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCountText: {
    fontSize: fontSize.xs,
    fontWeight: '600',
    color: colors.onInk,
  },
  info: {
    flex: 1,
    marginLeft: spacing.md,
    justifyContent: 'center',
  },
  /**
   * 列表日期。字号从 md 降到 sm：中文完整日期带星期（`2026 年 12 月 12 日 星期六`）
   * 比原来的 ISO 串（`2026-12-12`）长一倍多，md 字号在 360dp 手机上已经贴到条目右边界，
   * 系统字体放大后会折行、把短句挤下去。降一档后靠 fontWeight/颜色与下面的短句区分层次，
   * 信息量优先于字号。
   */
  date: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.ink,
  },
  /** 天气单独一行，比日期再小一档、用 muted：它是日期的注脚，不该和日期抢注意力 */
  weather: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  caption: {
    fontSize: fontSize.sm,
    color: colors.body,
    marginTop: spacing.xs,
  },
  templatePill: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  templateLabel: {
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  /** 缺图标注胶囊：正文照常显示，只多这一枚提示 */
  missingPill: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerSoft,
  },
  missingPillText: {
    fontSize: fontSize.xs,
    color: colors.danger,
    fontWeight: '600',
  },
  deleteBtn: {
    justifyContent: 'center',
    paddingLeft: spacing.sm,
    paddingRight: spacing.xs,
  },
  /** 年度影子书入口：历史页顶部的统计入口卡片 */
  annualEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  annualEntryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  annualEntryTexts: {
    marginLeft: spacing.sm,
  },
  annualEntryTitle: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.ink,
  },
  annualEntryHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: 2,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    marginTop: spacing.md,
    fontSize: fontSize.sm,
    color: colors.muted,
  },
  })
}
