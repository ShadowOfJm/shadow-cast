import { useState } from 'react'
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { router } from 'expo-router'
import { saveCard } from '../src/database'
import { importPhoto, pickImages, removePhoto } from '../src/photo'
import { TEMPLATES } from '../src/templates'
import type { TemplateName } from '../src/types'
import { CardView } from '../src/components/CardView'
import { TabBar } from '../src/components/TabBar'

const WEATHERS = ['晴', '多云', '阴', '小雨', '大雨', '雪', '雾', '大风']
const MOODS = ['😊 开心', '😌 平静', '😢 低落', '🥰 幸福', '😐 一般', '🤔 思考']
const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日']

function toLocalDateString(d: Date): string {
  const y = d.getFullYear()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${y}-${m}-${day}`
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function makeId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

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

  const year = calMonth.getFullYear()
  const month = calMonth.getMonth()
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = []
  for (let i = 0; i < firstWeekday; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  const rows: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))

  const onAddPhotos = async () => {
    if (photos.length >= 5) return
    const uris = await pickImages(5 - photos.length)
    const added: string[] = []
    for (const uri of uris) {
      try {
        const path = await importPhoto(uri)
        added.push(path)
      } catch {
        // 单张坏图跳过，不中断整批导入
      }
    }
    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added])
    } else if (uris.length > 0) {
      Alert.alert('导入失败', '所选照片无法读取，请换几张试试')
    }
  }

  const onRemovePhoto = async (path: string) => {
    await removePhoto(path)
    setPhotos((prev) => prev.filter((p) => p !== path))
  }

  const onSave = () => {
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
    const id = makeId()
    saveCard({
      id,
      date: selectedDate,
      weather,
      mood,
      location,
      caption,
      template,
      photoPaths: photos,
      createdAt: Date.now(),
    })
    Alert.alert('已保存')
    router.replace('history')
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionTitle}>选择日期</Text>
        <View style={styles.calendarHeader}>
          <Pressable style={styles.navBtn} onPress={() => setCalMonth(new Date(year, month - 1, 1))}>
            <MaterialCommunityIcons name="chevron-left" size={20} color="#14141f" />
          </Pressable>
          <Text style={styles.monthTitle}>{year}年{month + 1}月</Text>
          <Pressable style={styles.navBtn} onPress={() => setCalMonth(new Date(year, month + 1, 1))}>
            <MaterialCommunityIcons name="chevron-right" size={20} color="#14141f" />
          </Pressable>
        </View>
        <View style={styles.weekRow}>
          {WEEK_HEADERS.map((h) => (
            <Text key={h} style={styles.weekCell}>{h}</Text>
          ))}
        </View>
        {rows.map((row, ri) => (
          <View key={ri} style={styles.dayRow}>
            {row.map((day, di) => {
              if (day === null) return <View key={di} style={styles.dayCell} />
              const selected = selectedDate === toLocalDateString(new Date(year, month, day))
              const isToday = sameDay(new Date(year, month, day), today)
              return (
                <Pressable
                  key={di}
                  style={[styles.dayCell, isToday && styles.dayCellToday, selected && styles.dayCellSelected]}
                  onPress={() => {
                    const d = new Date(year, month, day)
                    setSelectedDate(toLocalDateString(d))
                    setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1))
                  }}
                >
                  <Text style={[styles.dayText, selected && styles.dayTextSelected]}>{day}</Text>
                </Pressable>
              )
            })}
          </View>
        ))}

        <Text style={styles.sectionTitle}>照片（{photos.length}/5）</Text>
        <Pressable style={styles.addPhotoBtn} onPress={onAddPhotos}>
          <Text style={styles.addPhotoText}>添加照片</Text>
        </Pressable>
        {photos.length > 0 && (
          <View style={styles.photoGrid}>
            {photos.map((p) => (
              <View key={p} style={styles.photoItem}>
                <Image source={{ uri: p }} style={styles.thumb} resizeMode="cover" />
                <Pressable style={styles.deleteBtn} onPress={() => onRemovePhoto(p)}>
                  <Text style={styles.deleteIcon}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.sectionTitle}>天气</Text>
        <View style={styles.chipRow}>
          {WEATHERS.map((w) => (
            <Pressable key={w} style={[styles.chip, weather === w && styles.chipActive]} onPress={() => setWeather(w)}>
              <Text style={[styles.chipText, weather === w && styles.chipTextActive]}>{w}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>心情</Text>
        <View style={styles.chipRow}>
          {MOODS.map((m) => (
            <Pressable key={m} style={[styles.chip, mood === m && styles.chipActive]} onPress={() => setMood(m)}>
              <Text style={[styles.chipText, mood === m && styles.chipTextActive]}>{m}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>地点</Text>
        <TextInput style={styles.input} placeholder="地点（可选）" value={location} onChangeText={setLocation} />

        <Text style={styles.sectionTitle}>一句话</Text>
        <TextInput
          style={styles.captionInput}
          placeholder="一句话记录今天…"
          value={caption}
          onChangeText={setCaption}
          multiline
          maxLength={80}
        />

        <Text style={styles.sectionTitle}>模板</Text>
        <View style={styles.templateRow}>
          {TEMPLATES.map((t) => (
            <Pressable key={t.name} style={[styles.templateBtn, template === t.name && styles.templateBtnActive]} onPress={() => setTemplate(t.name)}>
              <Text style={[styles.templateText, template === t.name && styles.templateTextActive]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>预览</Text>
        <CardView
          date={selectedDate}
          weather={weather}
          mood={mood}
          location={location}
          caption={caption}
          template={template}
          photos={photos}
        />

        <Pressable style={styles.saveBtn} onPress={onSave}>
          <Text style={styles.saveText}>保存卡片</Text>
        </Pressable>
      </ScrollView>
      <TabBar activeKey="index" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    padding: 16,
    paddingBottom: 80,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#14141f',
    marginTop: 16,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  navBtn: {
    padding: 4,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#14141f',
  },
  weekRow: {
    flexDirection: 'row',
    marginTop: 4,
  },
  weekCell: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    color: '#9a9aa8',
  },
  dayRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    margin: 1,
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: '#14141f',
  },
  dayCellSelected: {
    backgroundColor: '#14141f',
  },
  dayText: {
    color: '#14141f',
  },
  dayTextSelected: {
    color: '#fff',
  },
  addPhotoBtn: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#9a9aa8',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  addPhotoText: {
    color: '#14141f',
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  photoItem: {
    width: '30%',
    aspectRatio: 1,
    marginRight: 6,
    marginBottom: 10,
    borderRadius: 8,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  deleteBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 25,
    height: 25,
    borderRadius: 12.5,
    backgroundColor: 'rgba(0,0,0,.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteIcon: {
    color: '#fff',
    fontSize: 16,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e5e5ea',
    marginRight: 8,
    marginBottom: 8,
  },
  chipActive: {
    backgroundColor: '#14141f',
    borderColor: '#14141f',
  },
  chipText: {
    color: '#14141f',
  },
  chipTextActive: {
    color: '#fff',
  },
  input: {
    borderWidth: 1,
    borderColor: '#e5e5ea',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
    color: '#14141f',
  },
  captionInput: {
    borderWidth: 1,
    borderColor: '#e5e5ea',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 72,
    marginTop: 8,
    color: '#14141f',
  },
  templateRow: {
    flexDirection: 'row',
    marginTop: 8,
  },
  templateBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e5ea',
    marginRight: 8,
    alignItems: 'center',
  },
  templateBtnActive: {
    backgroundColor: '#14141f',
    borderColor: '#14141f',
  },
  templateText: {
    color: '#14141f',
  },
  templateTextActive: {
    color: '#fff',
  },
  saveBtn: {
    backgroundColor: '#14141f',
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  saveText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
})
