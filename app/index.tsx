import { useCallback, useMemo, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { saveCard } from '../src/database'
import { importPhotos, pickImages } from '../src/photo'
import { removePhotoIfUnreferenced } from '../src/cardService'
import { makeId } from '../src/lib/id'
import { toLocalDateString } from '../src/lib/date'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import type { TemplateName } from '../src/types'
import { CardForm, MAX_PHOTOS } from '../src/components/CardForm'
import type { CardFormValues } from '../src/components/CardForm'
import { Dialog } from '../src/components/Dialog'
import { showToast } from '../src/components/Toast'
import { TabBar } from '../src/components/TabBar'
import { colors, spacing } from '../src/theme'

/**
 * 新建卡片页的编排层：只组织保存流程，表单本身在 src/components/CardForm.tsx
 * （编辑页复用同一个组件，两边不会漂移）。
 */
export default function IndexScreen() {
  const { width: windowWidth } = useWindowDimensions()
  const bottomPadding = useTabBarPadding()
  // 页面左右各留一个 lg 内边距，卡片再宽也不超过 480
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)
  // 照片导入失败的提示。表单校验已经收进 CardForm，这里只管「导入」这一类失败。
  const [importError, setImportError] = useState<string | null>(null)

  // 初始值只算一次：CardForm 用 useState 接住它，之后由表单自己维护。
  // 每次渲染都新建对象不会出错（useState 只认第一次），但省掉无谓的分配。
  const initialValues = useMemo<CardFormValues>(
    () => ({
      date: toLocalDateString(new Date()),
      weather: '',
      mood: '',
      location: '',
      caption: '',
      template: 'minimal' as TemplateName,
      photos: [],
    }),
    []
  )

  // 选图 + 导入（并发上限 2、逐张容错）都在这里，表单只拿到成功那批路径
  const onAddPhotos = useCallback(async (currentCount: number) => {
    if (currentCount >= MAX_PHOTOS) return []
    const uris = await pickImages(MAX_PHOTOS - currentCount)
    // importPhotos 已经逐张容错：坏图跳过、返回成功那批，这里不用再包 try
    const added = await importPhotos(uris)
    if (added.length === 0 && uris.length > 0) {
      setImportError('所选照片无法读取，请换几张试试')
    }
    return added
  }, [])

  // 导入去重后这张文件可能正被某张已保存的卡片用着，不能直接删
  const onRemovePhoto = useCallback(async (path: string) => {
    await removePhotoIfUnreferenced(path)
  }, [])

  // 校验（天气/心情/一句话）已经收在 CardForm 内部，两页共用同一份提示；
  // 这里只负责「保存成功后去哪一页」。
  const onSubmit = useCallback((values: CardFormValues) => {
    saveCard({
      id: makeId(),
      date: values.date,
      weather: values.weather,
      mood: values.mood,
      location: values.location,
      caption: values.caption,
      template: values.template,
      photoPaths: values.photos,
      createdAt: Date.now(),
    })
    showToast('已保存')
    router.replace('history')
  }, [])

  return (
    <View style={styles.container}>
      <CardForm
        initialValues={initialValues}
        onSubmit={onSubmit}
        submitLabel="保存卡片"
        previewWidth={cardWidth}
        onAddPhotos={onAddPhotos}
        onRemovePhoto={onRemovePhoto}
        bottomPadding={bottomPadding}
      />
      <TabBar activeKey="index" />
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
})
