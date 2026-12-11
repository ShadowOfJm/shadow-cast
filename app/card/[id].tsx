import { useEffect, useRef, useState } from 'react'
import type { ElementRef } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import * as MediaLibrary from 'expo-media-library/legacy'
import { router, useLocalSearchParams } from 'expo-router'
import { deleteCard, getCard } from '../../src/database'
import { removePhotos } from '../../src/photo'
import { CardView } from '../../src/components/CardView'
import type { Card } from '../../src/types'

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const ref = useRef<ElementRef<typeof View>>(null)

  useEffect(() => {
    setCard(getCard(id))
    setLoading(false)
  }, [id])

  const onExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true)
      if (!perm.granted) {
        Alert.alert('无法导出', '需要相册写入权限才能保存图片')
        return
      }
      const uri = await captureRef(ref.current!, { format: 'png', quality: 1, result: 'tmpfile' })
      await MediaLibrary.saveToLibraryAsync(uri)
      Alert.alert('已保存到相册')
    } catch (e) {
      Alert.alert('导出失败', e instanceof Error ? e.message : String(e))
    } finally {
      setExporting(false)
    }
  }

  const onDelete = () => {
    if (!card) return
    Alert.alert('删除卡片', '同时删除本地照片文件', [
      { text: '取消' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          const c = deleteCard(card.id)
          if (c) await removePhotos(c.photoPaths)
          router.replace('history')
        },
      },
    ])
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <Text style={styles.fallbackText}>加载中…</Text>
      </View>
    )
  }

  if (!card) {
    return (
      <View style={styles.center}>
        <Text style={styles.fallbackText}>卡片不存在或已被删除</Text>
      </View>
    )
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View ref={ref} collapsable={false}>
        <CardView
          date={card.date}
          weather={card.weather}
          mood={card.mood}
          location={card.location}
          caption={card.caption}
          template={card.template}
          photos={card.photoPaths}
        />
      </View>
      {exporting ? (
        <View style={styles.exportingBar}>
          <ActivityIndicator />
          <Text style={styles.exportingText}>正在导出…</Text>
        </View>
      ) : (
        <Pressable style={styles.exportBtn} onPress={onExport}>
          <Text style={styles.exportText}>导出 PNG</Text>
        </Pressable>
      )}
      <Pressable style={styles.deleteBtn} onPress={onDelete}>
        <Text style={styles.deleteText}>删除卡片</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: '#9a9aa8',
    fontSize: 15,
  },
  exportingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
    height: 48,
  },
  exportingText: {
    marginLeft: 8,
    color: '#9a9aa8',
    fontSize: 15,
  },
  exportBtn: {
    backgroundColor: '#14141f',
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  exportText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  deleteBtn: {
    borderWidth: 1,
    borderColor: '#e5484d',
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  deleteText: {
    color: '#e5484d',
    fontSize: 16,
    fontWeight: '600',
  },
})
