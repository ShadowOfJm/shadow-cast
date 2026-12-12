import { useCallback, useMemo, useState } from 'react'
import { Alert, Image, Pressable, SectionList, StyleSheet, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { listCards } from '../src/database'
import { deleteCardWithPhotos } from '../src/cardService'
import { getDisplayPhotoPath } from '../src/photo'
import { getTemplate } from '../src/templates'
import { formatMonthLabel } from '../src/lib/date'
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
  const bottomPadding = useTabBarPadding()

  // 用 useFocusEffect 而不是 useEffect：从详情页 / 编辑页返回时列表页不会重新挂载，
  // 只在挂载时读一次会一直显示旧内容（编辑完看不到改动）。
  // 回调用 useCallback 固定，依赖为空——读库不依赖任何外部值，
  // 所以每次聚焦只读一次，不会形成「读库 → setState → 重渲染 → 再读库」的循环。
  useFocusEffect(
    useCallback(() => {
      setCards(listCards())
    }, [])
  )

  const sections = useMemo(() => groupByMonth(cards), [cards])

  const onDelete = (card: Card) => {
    // 同详情页：去重后照片可能被别的卡片共用，不能按张数承诺一定删文件。
    const photoNote =
      card.photoPaths.length > 0
        ? '不再被其他卡片使用的照片会一并删除，删除后无法恢复。'
        : '删除后无法恢复。'
    Alert.alert('删除卡片', photoNote, [
      { text: '取消' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          await deleteCardWithPhotos(card.id)
          setCards(listCards())
        },
      },
    ])
  }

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
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.rowWrap}>
              <PressableScale
                style={styles.row}
                activeScale={0.985}
                accessibilityLabel={`${item.date} 的卡片`}
                onPress={() => router.push(`/card/${item.id}`)}
              >
                <View style={styles.thumbBox}>
                  <View style={styles.thumbClip}>
                    {item.photoPaths[0] ? (
                      <Image
                        source={{ uri: getDisplayPhotoPath(item.photoPaths[0]) }}
                        style={styles.thumb}
                        resizeMode="cover"
                      />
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
                  {/* 条目里保留紧凑的 ISO 日期：分组标题已经写了「2026 年 12 月」，
                      条目再排一遍完整中文日期既重复，小屏上还会换行 */}
                  <Text style={styles.date}>{item.date}</Text>
                  <Text style={styles.caption} numberOfLines={2}>
                    {item.caption}
                  </Text>
                  <View style={styles.templatePill}>
                    <Text style={styles.templateLabel}>{getTemplate(item.template).label}</Text>
                  </View>
                </View>
              </PressableScale>
            </View>
            <Pressable
              style={styles.deleteBtn}
              onPress={() => onDelete(item)}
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
        )}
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
  date: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.ink,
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
