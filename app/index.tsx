import { useCallback, useMemo } from 'react'
import { StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { saveCard } from '../src/database'
import { removePhotoIfUnreferenced } from '../src/cardService'
import { makeId } from '../src/lib/id'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { useCardForm } from '../src/hooks/useCardForm'
import type { CardFormValues } from '../src/components/CardForm'
import { CardForm } from '../src/components/CardForm'
import { Dialog } from '../src/components/Dialog'
import { showToast } from '../src/components/Toast'
import { TabBar } from '../src/components/TabBar'
import { TopSafeArea } from '../src/components/TopSafeArea'
import { useTheme } from '../src/theme'
import type { ThemeColors } from '../src/theme'

/**
 * 新建卡片页的编排层：只组织保存流程，表单本身在 src/components/CardForm.tsx
 * （编辑页复用同一个组件，两边不会漂移）。
 */
export default function IndexScreen() {
  const bottomPadding = useTabBarPadding()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  // 宽度、初始值、选图导入、导入失败提示都由两页共用的 hook 给出
  const { cardWidth, initialValues, onAddPhotos, importErrorDialog } = useCardForm()
  // 新建页一定有初始值（hook 在不传 card 时给空表单）
  const formInitialValues = initialValues!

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
    <TopSafeArea style={styles.container}>
      <CardForm
        initialValues={formInitialValues}
        onSubmit={onSubmit}
        submitLabel="保存卡片"
        previewWidth={cardWidth}
        onAddPhotos={onAddPhotos}
        onRemovePhoto={onRemovePhoto}
        bottomPadding={bottomPadding}
      />
      <TabBar activeKey="index" />
      <Dialog {...importErrorDialog} />
    </TopSafeArea>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  })
}
