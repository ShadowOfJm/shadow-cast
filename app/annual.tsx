import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ElementRef } from 'react'
import { ActivityIndicator, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import * as MediaLibrary from 'expo-media-library/legacy'
import * as Sharing from 'expo-sharing'
import { router, useFocusEffect } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { listCards } from '../src/database'
import { getDisplayPhotoPath } from '../src/photo'
import { computeAnnualStats } from '../src/lib/annualShadow'
import { collectYears } from '../src/lib/annualYears'
import { AnnualBookView } from '../src/components/AnnualBookView'
import { Dialog } from '../src/components/Dialog'
import { PressableScale } from '../src/components/PressableScale'
import { showToast } from '../src/components/Toast'
import { fontSize, radius, spacing, useTheme } from '../src/theme'
import type { ThemeColors } from '../src/theme'
import type { Card } from '../src/types'

/**
 * 年度影子书：把一年的卡片资产变成「年度仪式」的只读视图。
 *
 * 纯统计展示：读 `listCards()` → `computeAnnualStats()`，不写库、不碰 schema。
 * 年份可切换（卡片里出现过的年份 ∪ 当前年），切到没有卡片的年份显示空态。
 * 导出 PNG 只截当前选中年份（safeYear）的内容，版式与预览共用 AnnualBookView。
 */

const EXPORT_WIDTH = 1080
/**
 * 就绪门控的兜底时长（同 app/card/[id].tsx）。正常情况 onLoad + onLayout 很快回调，
 * 计时器会被清掉；只有回调没来时才兜底，避免按钮永久禁用。
 */
const READY_TIMEOUT_MS = 8000

export default function AnnualScreen() {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [cards, setCards] = useState<Card[]>([])
  const [year, setYear] = useState<number>(new Date().getFullYear())
  const [busy, setBusy] = useState<'save' | 'share' | null>(null)
  // 导出 / 分享失败时的弹窗。title 固定，message 放具体原因。
  const [errorDialog, setErrorDialog] = useState<{ title: string; message: string } | null>(null)
  // 离屏导出副本的图片是否解码 + 是否完成布局，两者都满足才允许截图
  const [imagesReady, setImagesReady] = useState(false)
  const [exportLaidOut, setExportLaidOut] = useState(false)
  // 点导出才挂载、截完就卸载，避免常驻第二份年度书
  const [exportMounted, setExportMounted] = useState(false)
  const exportRef = useRef<ElementRef<typeof View>>(null)
  // ready 的同步镜像：等待循环里读 ref，不依赖异步的 state 闭包。
  const readyRef = useRef(false)

  // 按目标像素反算 dp 宽度：原生像素 = dp × 密度，正好等于 EXPORT_WIDTH。
  // 不传 captureRef 的 width/height，避免 2x 屏上 Bitmap.createScaledBitmap 插值糊图。
  const exportWidthDp = EXPORT_WIDTH / PixelRatio.get()
  const ready = imagesReady && exportLaidOut
  useEffect(() => {
    readyRef.current = ready
  }, [ready])

  useFocusEffect(
    useCallback(() => {
      setCards(listCards())
    }, [])
  )

  const years = useMemo(() => collectYears(cards, new Date().getFullYear()), [cards])
  // 当前选中年不在可选列表里（比如清库后只剩别的年份）时夹回列表末尾可用项
  const safeYear = years.includes(year) ? year : years[0] ?? year
  const stats = useMemo(() => computeAnnualStats(cards, safeYear), [cards, safeYear])

  // 精选缩略图：取这一年第一天的第一张卡的第一张照片（纯展示，不参与统计）
  const heroPhoto = useMemo(() => {
    const first = [...cards]
      .filter((c) => c.date.startsWith(`${safeYear}-`))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))[0]
    return first && first.photoPaths[0] ? getDisplayPhotoPath(first.photoPaths[0]) : null
  }, [cards, safeYear])

  const onPrevYear = useCallback(() => {
    const i = years.indexOf(safeYear)
    if (i > 0) setYear(years[i - 1])
  }, [years, safeYear])
  const onNextYear = useCallback(() => {
    const i = years.indexOf(safeYear)
    if (i >= 0 && i < years.length - 1) setYear(years[i + 1])
  }, [years, safeYear])

  // 未挂载副本时不需要兜底计时器，否则会凭空把就绪状态翻成 true，
  // 下一次导出就跳过等待直接截到空白。
  useEffect(() => {
    if (!exportMounted || ready) return
    const timer = setTimeout(() => {
      setImagesReady(true)
      setExportLaidOut(true)
    }, READY_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [exportMounted, ready])

  const onExportReadyChange = useCallback((value: boolean) => setImagesReady(value), [])

  const waitForReady = useCallback(async () => {
    const deadline = Date.now() + READY_TIMEOUT_MS
    while (!readyRef.current && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
    }
  }, [])

  /** 挂上离屏导出副本 → 等它就绪 → 执行截图 → 卸载；无论成功失败都在 finally 复位。 */
  const withExportCopy = useCallback(
    async (fn: () => Promise<void>) => {
      readyRef.current = false
      setImagesReady(false)
      setExportLaidOut(false)
      setExportMounted(true)
      try {
        await waitForReady()
        await fn()
      } finally {
        setBusy(null)
        setExportMounted(false)
        setImagesReady(false)
        setExportLaidOut(false)
        readyRef.current = false
      }
    },
    [waitForReady]
  )

  const captureBook = async (): Promise<string> => {
    const view = exportRef.current
    if (!view) {
      throw new Error('年度书尚未渲染完成，请稍后重试')
    }
    // 不传 width/height：导出副本的原生像素已经是 1080，再传一次只会让原生层重采样。
    // 高度随内容自适应，不裁切任何统计行。
    return captureRef(view, { format: 'png', quality: 1, result: 'tmpfile' })
  }

  const onSave = async () => {
    if (busy) return
    setBusy('save')
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true)
      if (!perm.granted) {
        setErrorDialog({ title: '无法导出', message: '需要相册写入权限才能保存图片' })
        return
      }
      await withExportCopy(async () => {
        const uri = await captureBook()
        await MediaLibrary.saveToLibraryAsync(uri)
        showToast('已保存到相册')
      })
    } catch (e) {
      setErrorDialog({ title: '导出失败', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  const onShare = async () => {
    if (busy) return
    setBusy('share')
    try {
      if (!(await Sharing.isAvailableAsync())) {
        setErrorDialog({ title: '无法分享', message: '当前设备不支持系统分享' })
        return
      }
      await withExportCopy(async () => {
        const uri = await captureBook()
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: '分享年度影子书' })
      })
    } catch (e) {
      setErrorDialog({ title: '分享失败', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  if (stats.cardCount === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.emptyYearBar}>
          <Text style={styles.yearText}>{safeYear} 年</Text>
        </View>
        <View style={styles.empty}>
          <MaterialCommunityIcons name="calendar-blank-outline" size={48} color={colors.border} />
          <Text style={styles.emptyText}>{safeYear} 年还没有影子</Text>
          <Text style={styles.emptyHint}>去新建一张卡片，年底再回来翻这本书</Text>
          <Pressable
            style={styles.emptyBtn}
            onPress={() => router.replace('/')}
            accessibilityLabel="去新建卡片"
          >
            <Text style={styles.emptyBtnText}>新建卡片</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const yearIndex = years.indexOf(safeYear)
  const toolbar = busy ? (
    <View style={styles.exportingBar}>
      <ActivityIndicator />
      <Text style={styles.exportingText}>
        {busy === 'share' ? '正在准备分享…' : '正在导出…'}
      </Text>
    </View>
  ) : (
    <View style={styles.toolbar}>
      <PressableScale style={styles.primaryBtn} onPress={onSave} accessibilityLabel="保存到相册">
        <Text style={styles.primaryText}>保存到相册</Text>
      </PressableScale>
      <PressableScale style={styles.secondaryBtn} onPress={onShare} accessibilityLabel="分享年度影子书">
        <Text style={styles.secondaryText}>分享年度影子书</Text>
      </PressableScale>
    </View>
  )

  return (
    <View style={styles.root}>
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        <AnnualBookView
          stats={stats}
          heroPhoto={heroPhoto}
          onPrevYear={onPrevYear}
          onNextYear={onNextYear}
          canPrevYear={yearIndex > 0}
          canNextYear={yearIndex >= 0 && yearIndex < years.length - 1}
          toolbar={toolbar}
        />
      </ScrollView>

      {/* 导出副本：只在点导出时挂载、截完立即卸载，挪到视口外但仍真实渲染。
          不能用 display:'none' 或 opacity:0 —— Android 上那两种会截出空白图。
          collapsable={false} 防止这层被原生层当成无用容器优化掉。 */}
      {exportMounted && (
        <View
          ref={exportRef}
          collapsable={false}
          pointerEvents="none"
          style={[styles.exportCopy, { width: exportWidthDp }]}
          onLayout={() => setExportLaidOut(true)}
        >
          <AnnualBookView
            stats={stats}
            heroPhoto={heroPhoto}
            onReadyChange={onExportReadyChange}
          />
        </View>
      )}

      <Dialog
        visible={errorDialog !== null}
        title={errorDialog?.title ?? ''}
        message={errorDialog?.message}
        actions={[{ label: '知道了' }]}
        onRequestClose={() => setErrorDialog(null)}
      />
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  emptyYearBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  yearText: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.ink,
    marginHorizontal: spacing.lg,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xxl,
  },
  emptyText: {
    marginTop: spacing.md,
    fontSize: fontSize.lg,
    fontWeight: '600',
    color: colors.ink,
  },
  emptyHint: {
    marginTop: spacing.xs,
    fontSize: fontSize.sm,
    color: colors.muted,
    textAlign: 'center',
  },
  emptyBtn: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
  emptyBtnText: {
    color: colors.onInk,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  toolbar: {
    flexDirection: 'row',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: colors.ink,
    borderRadius: radius.md,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: colors.onInk,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.ink,
    borderRadius: radius.md,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.ink,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  exportingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    marginBottom: spacing.lg,
  },
  exportingText: {
    marginLeft: spacing.sm,
    color: colors.muted,
    fontSize: fontSize.md,
  },
  exportCopy: {
    position: 'absolute',
    left: -9999,
    top: 0,
  },
  })
}
