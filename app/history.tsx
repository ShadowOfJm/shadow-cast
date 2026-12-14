import { useCallback, useMemo, useState } from 'react'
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
import { PressableScale } from '../src/components/PressableScale'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'
import type { Card } from '../src/types'

interface CardSection {
  /** 分组键，`YYYY-MM`，同时用作 SectionList 的 key */
  monthKey: string
  /** 分组标题，`2026 年 12 月` */
  title: string
  data: Card[]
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
function groupByMonth(cards: Card[]): CardSection[] {
  const sections: CardSection[] = []
  for (const card of cards) {
    const monthKey = card.date.slice(0, 7)
    const last = sections[sections.length - 1]
    if (last && last.monthKey === monthKey) {
      last.data.push(card)
      continue
    }
    sections.push({ monthKey, title: formatMonthLabel(monthKey), data: [card] })
  }
  return sections
}

export default function HistoryScreen() {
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

  const sections = useMemo(() => groupByMonth(cards), [cards])

  return (
    <View style={styles.container}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        // 组标题吸顶：卡片一多，滚到月中就看不见当前是几月了
        stickySectionHeadersEnabled
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          // 日期与天气各算一次，避免同一个纯函数在 JSX 里被调两遍（天气还要判空）。
          const displayDate = formatDisplayDate(item.date, 'list')
          const displayWeather = formatWeather(item.weather)
          const photoMissing = missingPhotoIds.has(item.id)
          return (
            <View style={styles.card}>
              <View style={styles.rowWrap}>
                <PressableScale
                  style={styles.row}
                  activeScale={0.985}
                  // 无障碍文案跟着可见日期走：可见文本已经是中文日期，
                  // 读屏再念 ISO 串会让人以为这是两个不同的字段。
                  accessibilityLabel={`${displayDate} 的卡片`}
                  onPress={() => router.push(`/card/${item.id}`)}
                >
                  <View style={styles.thumbBox}>
                    <View style={styles.thumbClip}>
                      {item.photoPaths[0] && !photoMissing ? (
                        <Image
                          source={{ uri: getDisplayPhotoPath(item.photoPaths[0]) }}
                          style={styles.thumb}
                          resizeMode="cover"
                        />
                      ) : item.photoPaths[0] && photoMissing ? (
                        // 照片丢了：占位上直接写清「照片丢失」，
                        // 比留一个灰块让用户自己猜要好。
                        <View style={[styles.thumbPlaceholder, styles.thumbMissing]}>
                          <Text style={styles.thumbMissingText}>照片丢失</Text>
                        </View>
                      ) : (
                        <View style={styles.thumbPlaceholder} />
                      )}
                    </View>
                    {item.photoPaths.length > 0 && (
                      <View style={styles.photoCount}>
                        <Text style={styles.photoCountText}>{item.photoPaths.length}</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.info}>
                    {/* 日期用列表样式（带完整年份和「星期六」），与卡片、导出 PNG 保持同一套
                        中文格式。分组标题虽然已经写了「2026 年 12 月」，这里仍保留完整日期：
                        三处格式一致是验收项，而且列表会滚动、吸顶标题离开视野后就只剩条目
                        自己，省掉年份反而要靠记忆。宽度不够时按 tail 省略，绝不允许折行——
                        折行会把下面的短句挤下去，条目高度跟着内容变化。 */}
                    <Text style={styles.date} numberOfLines={1} ellipsizeMode="tail">
                      {displayDate}
                    </Text>
                    {/* 天气单独一行，与卡片 meta 行同一套「图标 + 中文」文案。
                        不并进日期行：日期已经是满宽的长文本，再拼天气必然挤掉星期。 */}
                    {displayWeather.length > 0 && (
                      <Text style={styles.weather} numberOfLines={1}>
                        {displayWeather}
                      </Text>
                    )}
                    <Text style={styles.caption} numberOfLines={2}>
                      {item.caption}
                    </Text>
                    {photoMissing && (
                      <View style={styles.missingPill}>
                        <Text style={styles.missingPillText}>照片丢失</Text>
                      </View>
                    )}
                    <View style={styles.templatePill}>
                      <Text style={styles.templateLabel}>{getTemplate(item.template).label}</Text>
                    </View>
                  </View>
                </PressableScale>
              </View>
              <Pressable
                style={styles.deleteBtn}
                onPress={() => setDeleteTarget(item)}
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
        }}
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
    </View>
  )
}

const styles = StyleSheet.create({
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
