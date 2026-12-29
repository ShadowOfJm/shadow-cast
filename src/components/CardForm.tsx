import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { toLocalDateString } from '../lib/date'
import { validateCardForm } from '../lib/feedback'
import type { CardFormErrors } from '../lib/feedback'
import { WEATHERS } from '../lib/weather'
import type { TemplateName } from '../types'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'
import { useSunTimes } from '../hooks/useSunTimes'
import { Calendar } from './Calendar'
import { CardView } from './CardView'
import { ChipRow } from './ChipRow'
import { FieldError } from './FieldError'
import { PhotoPicker } from './PhotoPicker'
import { PressableScale } from './PressableScale'
import { SectionTitle } from './SectionTitle'
import { TemplatePicker } from './TemplatePicker'

const MOODS = ['😊 开心', '😌 平静', '😢 低落', '🥰 幸福', '😐 一般', '🤔 思考']
/** 照片上限。页面算「还能选几张」时要用同一个数，所以从这里导出，避免三处各写一份 */
export const MAX_PHOTOS = 5

/** 表单里所有可编辑字段。新建与编辑共用同一份结构，编辑页拿它做回填。 */
export interface CardFormValues {
  date: string
  weather: string
  mood: string
  location: string
  caption: string
  template: TemplateName
  photos: string[]
}

export interface CardFormProps {
  /** 初始值。编辑页传原卡片，新建页传空表单 */
  initialValues: CardFormValues
  /**
   * 保存。回调里拿到当前全部字段。
   *
   * **校验已经在组件内部做完**：天气/心情/一句话的必填检查与内联提示
   * 都收在这里（`validateCardForm` + `FieldError`），所以新建页与编辑页
   * 的提示文案与提示位置必然一致，不会出现「一处内联、一处弹窗」的漂移。
   * 页面只负责「保存后跳哪一页」，所以这个回调被调用时字段一定是合法的。
   */
  onSubmit: (values: CardFormValues) => void
  submitLabel: string
  /**
   * 实时预览的卡片宽度。由页面按窗口宽度算好传进来：
   * 表单组件不该自己去量窗口，否则同一个页面里两处宽度计算会各自漂移。
   */
  previewWidth: number
  /** 照片增删的副作用（落盘/引用计数）由页面提供，表单只负责调 */
  onAddPhotos: (currentCount: number) => Promise<string[]>
  onRemovePhoto: (path: string) => Promise<void>
  /** 底部标签栏高度，编辑页没有标签栏，需要区别对待 */
  bottomPadding: number
  /** 提交按钮下方的额外内容（编辑页放「取消」之类），新建页不传 */
  footer?: ReactNode
}

/**
 * 新建 / 编辑卡片共用的表单。
 *
 * 抽出来的理由：C1 之前新建表单整块写在 `app/index.tsx` 里，编辑页要用同一套
 * 字段和预览就只能复制一份，两边迟早漂移（改了一边漏了另一边）。
 * 这里把「字段状态 + 预览 + 保存按钮」收成一个受控组件，页面只负责
 * 提供初始值、接住 onSubmit、以及处理照片的落盘副作用。
 */
export function CardForm(props: CardFormProps) {
  const { initialValues, onSubmit, submitLabel, previewWidth, onAddPhotos, onRemovePhoto, bottomPadding, footer } =
    props
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [date, setDate] = useState<string>(initialValues.date)
  const [photos, setPhotos] = useState<string[]>(initialValues.photos)
  const [weather, setWeather] = useState<string>(initialValues.weather)
  const [mood, setMood] = useState<string>(initialValues.mood)
  const [location, setLocation] = useState<string>(initialValues.location)
  const [caption, setCaption] = useState<string>(initialValues.caption)
  const [template, setTemplate] = useState<TemplateName>(initialValues.template)
  const [calMonth, setCalMonth] = useState<Date>(() => {
    // 日历从初始日期所在月份打开：编辑一张去年的卡片时不该还停在当月
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(initialValues.date)
    if (!parts) return new Date()
    return new Date(Number(parts[1]), Number(parts[2]) - 1, 1)
  })
  const [busy, setBusy] = useState(false)
  // 当前三个必填字段的校验错误。空对象表示没有错误。
  const [errors, setErrors] = useState<CardFormErrors>({})

  // 弧线的日出日落跟着表单里选的日期走（不是「今天」）：用户在日历上翻到
  // 上个月补记一张卡片时，弧线该是那一天的日照长度。
  const { sunTimes, now } = useSunTimes(date)

  const onChangeMonth = useCallback((m: Date) => setCalMonth(m), [])
  const onSelectDate = useCallback((d: string) => setDate(d), [])
  // 用户改了字段就顺手撤掉这条提示：红字还挂着、输入已经合法，比不提示更误导人。
  const onWeatherChange = useCallback((v: string) => {
    setWeather(v)
    setErrors((prev) => (prev.weather ? { ...prev, weather: undefined } : prev))
  }, [])
  const onMoodChange = useCallback((v: string) => {
    setMood(v)
    setErrors((prev) => (prev.mood ? { ...prev, mood: undefined } : prev))
  }, [])
  const onTemplateChange = useCallback((t: TemplateName) => setTemplate(t), [])

  const onCaptionChange = useCallback((text: string) => {
    setCaption(text)
    setErrors((prev) => (prev.caption ? { ...prev, caption: undefined } : prev))
  }, [])

  // 依赖 photos.length：它决定这次还能选几张，闭包里必须是最新长度
  const handleAddPhotos = useCallback(async () => {
    if (photos.length >= MAX_PHOTOS || busy) return
    setBusy(true)
    try {
      const added = await onAddPhotos(photos.length)
      if (added.length === 0) return
      // 函数式更新：等待期间照片状态可能已变，也不会覆盖。
      // 按路径去重：导入去重命中已有文件时会返回同一个路径，若这张图
      // 之前已经加进本卡片，直接 push 会让数组里出现两条相同路径
      // （预览里两张一模一样的图，React key 也会重复）。
      setPhotos((prev) => {
        const merged = [...prev]
        for (const path of added) {
          if (!merged.includes(path) && merged.length < MAX_PHOTOS) {
            merged.push(path)
          }
        }
        return merged
      })
    } finally {
      setBusy(false)
    }
  }, [photos.length, busy, onAddPhotos])

  // 只用函数式更新、不读 photos，空依赖安全
  const handleRemovePhoto = useCallback(
    async (path: string) => {
      // 导入去重后这张文件可能正被某张已保存的卡片用着，删文件要过引用计数，
      // 具体判断在页面传进来的 onRemovePhoto 里（走 cardService）。
      await onRemovePhoto(path)
      setPhotos((prev) => prev.filter((p) => p !== path))
    },
    [onRemovePhoto]
  )

  const handleReorder = useCallback((next: string[]) => setPhotos(next), [])

  const handleSubmit = useCallback(() => {
    // 校验放在这里而不是页面里：新建页和编辑页共用这一个组件，
    // 校验与提示文案只此一份，两边不可能漂移。
    const nextErrors = validateCardForm({ weather, mood, caption })
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    onSubmit({ date, weather, mood, location, caption, template, photos })
  }, [onSubmit, date, weather, mood, location, caption, template, photos])

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}>
      <Calendar month={calMonth} selectedDate={date} onSelectDate={onSelectDate} onChangeMonth={onChangeMonth} />
      <PhotoPicker
        photos={photos}
        max={MAX_PHOTOS}
        onAdd={handleAddPhotos}
        onRemove={handleRemovePhoto}
        onReorder={handleReorder}
      />
      <SectionTitle>天气</SectionTitle>
      <ChipRow options={WEATHERS} value={weather} onChange={onWeatherChange} />
      <FieldError message={errors.weather} />
      <SectionTitle>心情</SectionTitle>
      <ChipRow options={MOODS} value={mood} onChange={onMoodChange} />
      <FieldError message={errors.mood} />
      <SectionTitle>地点</SectionTitle>
      <TextInput style={styles.input} placeholder="地点（可选）" value={location} onChangeText={setLocation} />
      <SectionTitle>一句话</SectionTitle>
      <TextInput
        style={[styles.input, styles.captionInput]}
        placeholder="一句话记录今天…"
        value={caption}
        onChangeText={onCaptionChange}
        multiline
        maxLength={80}
      />
      <FieldError message={errors.caption} />
      <TemplatePicker value={template} onChange={onTemplateChange} />
      <SectionTitle>预览</SectionTitle>
      <View style={styles.previewWrap}>
        <CardView
          date={date}
          weather={weather}
          mood={mood}
          location={location}
          caption={caption}
          template={template}
          photos={photos}
          width={previewWidth}
          sunTimes={sunTimes}
          now={now}
        />
      </View>
      <PressableScale style={styles.saveBtn} onPress={handleSubmit} accessibilityLabel={submitLabel}>
        <Text style={styles.saveText}>{submitLabel}</Text>
      </PressableScale>
      {footer}
    </ScrollView>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: { padding: spacing.lg },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    // 原值 10，theme 刻度上没有 10
    borderRadius: radius.md - 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    marginTop: spacing.sm,
    color: colors.ink,
  },
  captionInput: { minHeight: 72 },
  previewWrap: { alignSelf: 'center' },
  saveBtn: {
    backgroundColor: colors.ink,
    borderRadius: radius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  saveText: { color: colors.onInk, fontSize: fontSize.lg, fontWeight: '600' },
  })
}
