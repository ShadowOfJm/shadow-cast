import { memo } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { getDisplayPhotoPath } from '../photo'
import { colors, fontSize, radius, spacing } from '../theme'
import { PressableScale } from './PressableScale'
import { SectionTitle } from './SectionTitle'

export interface PhotoPickerProps {
  photos: string[]
  /** 上限张数，到顶后「添加照片」不再响应 */
  max: number
  onAdd: () => void
  onRemove: (p: string) => void
}

/**
 * 照片选择：分区标题（含已选张数）+ 添加入口 + 已选缩略图网格（带删除叉）。
 * 取图/落盘由调用方负责，这里只管展示与回调。
 */
export const PhotoPicker = memo(function PhotoPicker({ photos, max, onAdd, onRemove }: PhotoPickerProps) {
  return (
    <>
      <SectionTitle>
        照片（{photos.length}/{max}）
      </SectionTitle>
      <PressableScale style={styles.addBtn} onPress={onAdd} accessibilityLabel="添加照片">
        <Text style={styles.addText}>添加照片</Text>
      </PressableScale>
      {photos.length > 0 && (
        <View style={styles.grid}>
          {photos.map((p) => (
            <View key={p} style={styles.item}>
              <Image source={{ uri: getDisplayPhotoPath(p) }} style={styles.thumb} resizeMode="cover" />
              <Pressable style={styles.deleteBtn} onPress={() => onRemove(p)} accessibilityLabel="删除这张照片">
                <Text style={styles.deleteIcon}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </>
  )
})

const styles = StyleSheet.create({
  addBtn: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.muted,
    // 原值 10，theme 刻度上没有 10
    borderRadius: radius.md - 2,
    padding: spacing.md,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  addText: {
    color: colors.ink,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: spacing.sm,
  },
  item: {
    width: '30%',
    aspectRatio: 1,
    // 缩略图之间靠右/下留缝，和 flexWrap 配合；4 的倍数刻度上没有 6/10，保持原间距
    marginRight: 6,
    marginBottom: 10,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: radius.sm,
  },
  deleteBtn: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: 25,
    height: 25,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteIcon: {
    color: colors.onInk,
    fontSize: fontSize.lg,
    lineHeight: fontSize.lg + 2,
  },
})
