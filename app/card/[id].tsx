import { useEffect, useRef, useState } from 'react'
import type { ElementRef } from 'react'
import { ActivityIndicator, Alert, PixelRatio, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import * as MediaLibrary from 'expo-media-library/legacy'
import * as Sharing from 'expo-sharing'
import { router, useLocalSearchParams } from 'expo-router'
import { deleteCard, getCard } from '../../src/database'
import { removePhotos } from '../../src/photo'
import { CardView } from '../../src/components/CardView'
import { PressableScale } from '../../src/components/PressableScale'
import { colors, fontSize, radius, spacing } from '../../src/theme'
import type { Card } from '../../src/types'

const EXPORT_WIDTH = 1080

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'save' | 'share' | null>(null)
  const [cardSize, setCardSize] = useState<{ width: number; height: number } | null>(null)
  const ref = useRef<ElementRef<typeof View>>(null)
  const { width: windowWidth } = useWindowDimensions()
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)

  useEffect(() => {
    setCard(getCard(id))
    setLoading(false)
  }, [id])

  const captureCard = async (): Promise<string> => {
    const view = ref.current
    if (!view) {
      throw new Error('卡片尚未渲染完成，请稍后重试')
    }
    // 卡片按 dp 布局，实际像素是 dp × 设备密度。只有原生像素不足 1080 时才放大，
    // 避免把本来就够清晰的截图再插值一遍。
    const nativeWidth = cardSize ? Math.round(cardSize.width * PixelRatio.get()) : 0
    const options =
      cardSize && nativeWidth < EXPORT_WIDTH
        ? {
            format: 'png' as const,
            quality: 1,
            result: 'tmpfile' as const,
            width: EXPORT_WIDTH,
            height: Math.round((EXPORT_WIDTH * cardSize.height) / cardSize.width),
          }
        : { format: 'png' as const, quality: 1, result: 'tmpfile' as const }
    return captureRef(view, options)
  }

  const onSave = async () => {
    if (busy) return
    setBusy('save')
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true)
      if (!perm.granted) {
        Alert.alert('无法导出', '需要相册写入权限才能保存图片')
        return
      }
      const uri = await captureCard()
      await MediaLibrary.saveToLibraryAsync(uri)
      Alert.alert('已保存到相册')
    } catch (e) {
      Alert.alert('导出失败', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const onShare = async () => {
    if (busy) return
    setBusy('share')
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('无法分享', '当前设备不支持系统分享')
        return
      }
      const uri = await captureCard()
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: '分享卡片' })
    } catch (e) {
      Alert.alert('分享失败', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const onDelete = () => {
    if (!card) return
    const photoNote =
      card.photoPaths.length > 0
        ? `同时删除 ${card.photoPaths.length} 张本地照片文件，删除后无法恢复。`
        : '删除后无法恢复。'
    Alert.alert('删除卡片', photoNote, [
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
      <View
        ref={ref}
        collapsable={false}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout
          if (width > 0 && height > 0) setCardSize({ width, height })
        }}
      >
        <CardView
          date={card.date}
          weather={card.weather}
          mood={card.mood}
          location={card.location}
          caption={card.caption}
          template={card.template}
          photos={card.photoPaths}
          width={cardWidth}
        />
      </View>
      {busy ? (
        <View style={styles.exportingBar}>
          <ActivityIndicator />
          <Text style={styles.exportingText}>
            {busy === 'share' ? '正在准备分享…' : '正在导出…'}
          </Text>
        </View>
      ) : (
        <>
          <PressableScale style={styles.primaryBtn} onPress={onSave} accessibilityLabel="保存到相册">
            <Text style={styles.primaryText}>保存到相册</Text>
          </PressableScale>
          <PressableScale style={styles.secondaryBtn} onPress={onShare} accessibilityLabel="分享卡片">
            <Text style={styles.secondaryText}>分享卡片</Text>
          </PressableScale>
        </>
      )}
      <Pressable
        style={[styles.deleteBtn, busy ? styles.deleteBtnDisabled : null]}
        onPress={onDelete}
        disabled={busy !== null}
      >
        <Text style={styles.deleteText}>删除卡片</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: colors.muted,
    fontSize: fontSize.md,
  },
  exportingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
    height: 48,
  },
  exportingText: {
    marginLeft: spacing.sm,
    color: colors.muted,
    fontSize: fontSize.md,
  },
  primaryBtn: {
    backgroundColor: colors.ink,
    borderRadius: radius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  primaryText: {
    color: colors.onInk,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.ink,
    borderRadius: radius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
  },
  secondaryText: {
    color: colors.ink,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  deleteBtn: {
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
  },
  deleteBtnDisabled: {
    opacity: 0.4,
  },
  deleteText: {
    color: colors.danger,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
})
