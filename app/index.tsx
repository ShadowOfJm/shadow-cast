import { useCallback, useState } from 'react'
import { Alert, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { saveCard } from '../src/database'
import { importPhotos, pickImages } from '../src/photo'
import { removePhotoIfUnreferenced } from '../src/cardService'
import { makeId } from '../src/lib/id'
import { toLocalDateString } from '../src/lib/date'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import type { TemplateName } from '../src/types'
import { CardView } from '../src/components/CardView'
import { TabBar } from '../src/components/TabBar'
import { Calendar } from '../src/components/Calendar'
import { ChipRow } from '../src/components/ChipRow'
import { PhotoPicker } from '../src/components/PhotoPicker'
import { TemplatePicker } from '../src/components/TemplatePicker'
import { PressableScale } from '../src/components/PressableScale'
import { SectionTitle } from '../src/components/SectionTitle'
import { colors, fontSize, radius, spacing } from '../src/theme'

const WEATHERS = ['晴', '多云', '阴', '小雨', '大雨', '雪', '雾', '大风']
const MOODS = ['😊 开心', '😌 平静', '😢 低落', '🥰 幸福', '😐 一般', '🤔 思考']
const MAX_PHOTOS = 5

/**
 * 新建卡片页的编排层：只持有 state、组织保存流程，把 props 分发给各区块组件。
 * 视觉细节在 src/components/*，日期计算在 src/lib/date.ts。
 */
export default function IndexScreen() {
  const today = new Date()
  const [selectedDate, setSelectedDate] = useState<string>(toLocalDateString(today))
  const [photos, setPhotos] = useState<string[]>([])
  const [weather, setWeather] = useState<string>('')
  const [mood, setMood] = useState<string>('')
  const [location, setLocation] = useState<string>('')
  const [caption, setCaption] = useState<string>('')
  const [template, setTemplate] = useState<TemplateName>('minimal')
  const [calMonth, setCalMonth] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), 1))
  const { width: windowWidth } = useWindowDimensions()
  const bottomPadding = useTabBarPadding()
  // 页面左右各留一个 lg 内边距，卡片再宽也不超过 480
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)

  const onChangeMonth = useCallback((m: Date) => setCalMonth(m), [])
  const onSelectDate = useCallback((d: string) => setSelectedDate(d), [])
  const onWeatherChange = useCallback((v: string) => setWeather(v), [])
  const onMoodChange = useCallback((v: string) => setMood(v), [])
  const onTemplateChange = useCallback((t: TemplateName) => setTemplate(t), [])

  // 依赖 photos.length：它决定这次还能选几张，闭包里必须是最新长度
  const onAddPhotos = useCallback(async () => {
    if (photos.length >= MAX_PHOTOS) return
    const uris = await pickImages(MAX_PHOTOS - photos.length)
    // 并发导入（上限 2）比逐张 await 快得多，低端机的内存上限由 importPhotos 自己控制。
    // 它已经逐张容错：坏图跳过、返回成功那批，这里不用再包 try。
    const added = await importPhotos(uris)
    if (added.length > 0) {
      // 函数式更新：即使等待期间已有照片写入，也不会覆盖。
      // 按路径去重：去重导入命中已有文件时会返回同一个路径，如果这张图
      // 之前已经加进本卡片（分两批选到同一张），直接 push 会让照片数组里
      // 出现两条相同路径——预览里两张一模一样的图，React key 也会重复。
      setPhotos((prev) => {
        const merged = [...prev]
        for (const path of added) {
          if (!merged.includes(path) && merged.length < MAX_PHOTOS) {
            merged.push(path)
          }
        }
        return merged
      })
    } else if (uris.length > 0) {
      Alert.alert('导入失败', '所选照片无法读取，请换几张试试')
    }
  }, [photos.length])

  // 只用函数式更新、不读 photos，空依赖安全
  const onRemovePhoto = useCallback(async (path: string) => {
    // 导入去重后这张文件可能正被某张已保存的卡片用着，不能直接删。
    await removePhotoIfUnreferenced(path)
    setPhotos((prev) => prev.filter((p) => p !== path))
  }, [])

  // 校验顺序固定：天气 → 心情 → 一句话，不能调换
  const onSave = useCallback(() => {
    if (!weather) {
      Alert.alert('请选择天气')
      return
    }
    if (!mood) {
      Alert.alert('请选择心情')
      return
    }
    if (!caption.trim()) {
      Alert.alert('请填写一句话')
      return
    }
    saveCard({ id: makeId(), date: selectedDate, weather, mood, location, caption, template,
      photoPaths: photos, createdAt: Date.now() })
    Alert.alert('已保存')
    router.replace('history')
  }, [weather, mood, caption, selectedDate, location, template, photos])

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}>
        <Calendar month={calMonth} selectedDate={selectedDate} onSelectDate={onSelectDate} onChangeMonth={onChangeMonth} />
        <PhotoPicker photos={photos} max={MAX_PHOTOS} onAdd={onAddPhotos} onRemove={onRemovePhoto} />
        <SectionTitle>天气</SectionTitle>
        <ChipRow options={WEATHERS} value={weather} onChange={onWeatherChange} />
        <SectionTitle>心情</SectionTitle>
        <ChipRow options={MOODS} value={mood} onChange={onMoodChange} />
        <SectionTitle>地点</SectionTitle>
        <TextInput style={styles.input} placeholder="地点（可选）" value={location} onChangeText={setLocation} />
        <SectionTitle>一句话</SectionTitle>
        <TextInput style={[styles.input, styles.captionInput]} placeholder="一句话记录今天…" value={caption}
          onChangeText={setCaption} multiline maxLength={80} />
        <TemplatePicker value={template} onChange={onTemplateChange} />
        <SectionTitle>预览</SectionTitle>
        {/* 卡片宽度被 480 上限锁住，宽屏上比内容区窄，不加居中会贴左 */}
        <View style={styles.previewWrap}>
          <CardView date={selectedDate} weather={weather} mood={mood} location={location} caption={caption}
            template={template} photos={photos} width={cardWidth} />
        </View>
        <PressableScale style={styles.saveBtn} onPress={onSave} accessibilityLabel="保存卡片">
          <Text style={styles.saveText}>保存卡片</Text>
        </PressableScale>
      </ScrollView>
      <TabBar activeKey="index" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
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
