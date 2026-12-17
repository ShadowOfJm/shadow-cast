import { useCallback, useMemo, useState } from 'react'
import { useWindowDimensions } from 'react-native'
import { importPhotos, pickImages } from '../photo'
import { toLocalDateString } from '../lib/date'
import { MAX_PHOTOS } from '../components/CardForm'
import type { CardFormValues } from '../components/CardForm'
import type { Card } from '../types'
import { spacing } from '../theme'

export interface UseCardFormOptions {
  /**
   * 编辑页传已加载的卡片，用它生成表单初始值；
   * 新建页不传，初始值为空表单。
   */
  card?: Card | null
}

export interface UseCardFormResult {
  /** 与两页共用的预览宽度口径（左右各一个 lg 内边距，上限 480） */
  cardWidth: number
  /** CardForm 的初始值；新建页恒非 null，编辑页卡片加载前为 null */
  initialValues: CardFormValues | null
  /** 选图 + 导入，返回成功导入的路径（并发/逐张容错在 importPhotos 内） */
  onAddPhotos: (currentCount: number) => Promise<string[]>
  /** 导入失败 Dialog 的全部 props，点「知道了」只清错误、不关页面 */
  importErrorDialog: {
    visible: boolean
    title: string
    message: string | undefined
    actions: { label: string }[]
    onRequestClose: () => void
  }
}

/**
 * 新建页与编辑页共用的表单编排：宽度、初始值、选图导入、导入失败提示。
 *
 * 这几件事在两页里原本逐字重复，改一处很容易漏另一处（比如 MAX_PHOTOS 的上限
 * 或导入失败文案）。提交/删图的逻辑两页不同，仍留在各自页面里。
 */
export function useCardForm(options: UseCardFormOptions = {}): UseCardFormResult {
  const { card } = options
  const { width: windowWidth } = useWindowDimensions()
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)
  const [importError, setImportError] = useState<string | null>(null)

  const clearImportError = useCallback(() => setImportError(null), [])

  // 初始值只算一次：CardForm 用 useState 接住它，之后由表单自己维护。
  // 每次渲染都新建对象不会出错，但省掉无谓的分配。
  const initialValues = useMemo<CardFormValues | null>(() => {
    if (card) {
      return {
        date: card.date,
        weather: card.weather,
        mood: card.mood,
        location: card.location,
        caption: card.caption,
        template: card.template,
        photos: card.photoPaths,
      }
    }
    return {
      date: toLocalDateString(new Date()),
      weather: '',
      mood: '',
      location: '',
      caption: '',
      template: 'minimal',
      photos: [],
    }
  }, [card])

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

  const importErrorDialog = useMemo(
    () => ({
      visible: importError !== null,
      title: '导入失败',
      message: importError ?? undefined,
      actions: [{ label: '知道了' }],
      onRequestClose: clearImportError,
    }),
    [importError, clearImportError]
  )

  return { cardWidth, initialValues, onAddPhotos, importErrorDialog }
}
