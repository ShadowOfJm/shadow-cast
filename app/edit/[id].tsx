import { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getCard, saveCard } from '../../src/database'
import { importPhotos, pickImages } from '../../src/photo'
import { removePhotoIfUnreferenced } from '../../src/cardService'
import type { Card } from '../../src/types'
import { CardForm, MAX_PHOTOS } from '../../src/components/CardForm'
import type { CardFormValues } from '../../src/components/CardForm'
import { Dialog } from '../../src/components/Dialog'
import { colors, fontSize, spacing } from '../../src/theme'

/**
 * 编辑已保存的卡片。
 *
 * 保存走 `saveCard`（`INSERT OR REPLACE`）：主键还是原 id，所以不会产生重复卡片，
 * `createdAt` 也原样带回去——它记录的是「这张卡片是什么时候做的」，
 * 改个错别字不该把它刷成今天。
 */
export default function EditCardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  const { width: windowWidth } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // 编辑页没有底部标签栏，只需要给系统手势条留出空白
  const bottomPadding = insets.bottom + spacing.xxl
  // 和新建页保持同一个宽度口径，否则同一个表单在两个页面里预览大小不同
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)
  // 照片导入失败的提示（校验提示在 CardForm 内部，两页一致）
  const [importError, setImportError] = useState<string | null>(null)

  useEffect(() => {
    setCard(getCard(id))
    setLoading(false)
  }, [id])

  const initialValues = useMemo<CardFormValues | null>(() => {
    if (!card) return null
    return {
      date: card.date,
      weather: card.weather,
      mood: card.mood,
      location: card.location,
      caption: card.caption,
      template: card.template,
      photos: card.photoPaths,
    }
  }, [card])

  const onAddPhotos = useCallback(async (currentCount: number) => {
    if (currentCount >= MAX_PHOTOS) return []
    const uris = await pickImages(MAX_PHOTOS - currentCount)
    const added = await importPhotos(uris)
    if (added.length === 0 && uris.length > 0) {
      setImportError('所选照片无法读取，请换几张试试')
    }
    return added
  }, [])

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
      <Dialog
        visible={importError !== null}
        title="导入失败"
        message={importError ?? undefined}
        actions={[{ label: '知道了' }]}
        onRequestClose={() => setImportError(null)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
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
