import { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getCard, saveCard } from '../../src/database'
import { removePhotoIfUnreferenced } from '../../src/cardService'
import type { Card } from '../../src/types'
import { useCardForm } from '../../src/hooks/useCardForm'
import { CardForm } from '../../src/components/CardForm'
import type { CardFormValues } from '../../src/components/CardForm'
import { Dialog } from '../../src/components/Dialog'
import { fontSize, spacing, useTheme } from '../../src/theme'
import type { ThemeColors } from '../../src/theme'

/**
 * 编辑已保存的卡片。
 *
 * 保存走 `saveCard`（`INSERT OR REPLACE`）：主键还是原 id，所以不会产生重复卡片，
 * `createdAt` 也原样带回去——它记录的是「这张卡片是什么时候做的」，
 * 改个错别字不该把它刷成今天。
 */
export default function EditCardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  // 编辑页没有底部标签栏，只需要给系统手势条留出空白
  const insets = useSafeAreaInsets()
  const bottomPadding = insets.bottom + spacing.xxl
  // 宽度、初始值、选图导入、导入失败提示都由两页共用的 hook 给出
  const { cardWidth, initialValues, onAddPhotos, importErrorDialog } = useCardForm({ card })

  useEffect(() => {
    setCard(getCard(id))
    setLoading(false)
  }, [id])

  /**
   * 编辑时从表单里移除一张照片。
   *
   * 这里**不能**无条件调 `removePhotoIfUnreferenced`：库里这张卡片此刻还引用着
   * 该文件，引用计数会判成「有人用」而跳过删除——文件一直留到下次启动清扫。
   * 所以只有「这次编辑新加进来、还没进过库」的照片才在这里直接回收；
   * 原卡片在用的那些等保存成功、库里不再引用之后再删（见 onSubmit）。
   */
  const onRemovePhoto = useCallback(
    async (path: string) => {
      if (card && card.photoPaths.includes(path)) {
        return
      }
      await removePhotoIfUnreferenced(path)
    },
    [card]
  )

  const onSubmit = useCallback(
    (values: CardFormValues) => {
      if (!card) return
      // id 与 createdAt 用原卡片的：这就是「编辑」而不是「另存为」
      saveCard({
        id: card.id,
        date: values.date,
        weather: values.weather,
        mood: values.mood,
        location: values.location,
        caption: values.caption,
        template: values.template,
        photoPaths: values.photos,
        createdAt: card.createdAt,
      })
      // 保存之后库里才不再引用被删掉的照片，这时回收才既安全又及时。
      // 不 await：删文件失败只意味着多占一点空间，不该卡住返回上一页。
      const removed = card.photoPaths.filter((p) => !values.photos.includes(p))
      for (const path of removed) {
        void removePhotoIfUnreferenced(path)
      }
      if (router.canGoBack()) {
        router.back()
      } else {
        // 冷启动直达编辑页（分享链接、深链）时没有上一页可退，回详情页
        router.replace(`/card/${card.id}`)
      }
    },
    [card]
  )

  if (loading) {
    return (
      <View style={styles.center}>
        <Text style={styles.fallbackText}>加载中…</Text>
      </View>
    )
  }

  if (!card || !initialValues) {
    return (
      <View style={styles.center}>
        <Text style={styles.fallbackText}>卡片不存在或已被删除</Text>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <CardForm
        initialValues={initialValues}
        onSubmit={onSubmit}
        submitLabel="保存修改"
        previewWidth={cardWidth}
        onAddPhotos={onAddPhotos}
        onRemovePhoto={onRemovePhoto}
        bottomPadding={bottomPadding}
      />
      <Dialog {...importErrorDialog} />
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: colors.muted,
    fontSize: fontSize.md,
  },
  })
}
