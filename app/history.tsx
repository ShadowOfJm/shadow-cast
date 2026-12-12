import { useEffect, useState } from 'react'
import { Alert, FlatList, Image, Pressable, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { listCards } from '../src/database'
import { deleteCardWithPhotos } from '../src/cardService'
import { getDisplayPhotoPath } from '../src/photo'
import { getTemplate } from '../src/templates'
import { TabBar } from '../src/components/TabBar'
import { PressableScale } from '../src/components/PressableScale'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'
import type { Card } from '../src/types'

export default function HistoryScreen() {
  const [cards, setCards] = useState<Card[]>([])
  const bottomPadding = useTabBarPadding()

  useEffect(() => {
    setCards(listCards())
  }, [])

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
      <FlatList
        data={cards}
        keyExtractor={(item) => item.id}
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
            <MaterialCommunityIcons
              name="image-multiple-outline"
              size={48}
              color={colors.border}
            />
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
