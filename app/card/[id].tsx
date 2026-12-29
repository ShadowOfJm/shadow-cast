import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ElementRef } from 'react'
import { ActivityIndicator, PixelRatio, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import * as MediaLibrary from 'expo-media-library/legacy'
import * as Sharing from 'expo-sharing'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { getCard } from '../../src/database'
import { deleteCardWithPhotos } from '../../src/cardService'
import { getStorageHealth } from '../../src/storageHealth'
import { deleteCardConfirmText } from '../../src/lib/feedback'
import { CardView } from '../../src/components/CardView'
import { Dialog } from '../../src/components/Dialog'
import { PressableScale } from '../../src/components/PressableScale'
import { showToast } from '../../src/components/Toast'
import { useSunTimes } from '../../src/hooks/useSunTimes'
import { fontSize, radius, spacing, useTheme } from '../../src/theme'
import type { ThemeColors } from '../../src/theme'
import type { Card } from '../../src/types'

const EXPORT_WIDTH = 1080
/**
 * 就绪门控的兜底时长。正常情况下 onLoad 几百毫秒内就到，计时器会被清掉、不生效；
 * 只有 onLoad/onError 都没回调、或导出副本没触发 onLayout 时才会用到，
 * 避免整页按钮被永久锁死（宁可在极端情况下截到空白，也不能让用户没法操作）。
 * 留 8 秒是为了低端机上 5 张 1600px 图也来得及解码完。
 */
const READY_TIMEOUT_MS = 8000

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'save' | 'share' | null>(null)
  // 导出 / 分享失败时的弹窗。title 固定，message 放具体原因。
  const [errorDialog, setErrorDialog] = useState<{ title: string; message: string } | null>(null)
  // 删除二次确认
  const [deleteVisible, setDeleteVisible] = useState(false)
  // 这张卡片的照片是否已经丢了（库里有引用、磁盘上没文件）
  const [photoMissing, setPhotoMissing] = useState(false)
  // 导出副本的图片是否全部解码 + 是否完成布局，两个条件都满足才允许截图
  const [imagesReady, setImagesReady] = useState(false)
  const [exportLaidOut, setExportLaidOut] = useState(false)
  // 导出副本是否挂载。改为「点导出才挂载、截完就卸载」：
  // 之前从进页面起就常驻一份离屏卡片，与预览共享 sunTimes/now，开销翻倍。
  const [exportMounted, setExportMounted] = useState(false)
  const exportRef = useRef<ElementRef<typeof View>>(null)
  // ready 的同步镜像：等待循环里读 ref，不依赖异步的 state 闭包。
  const readyRef = useRef(false)
  const { width: windowWidth } = useWindowDimensions()
  const cardWidth = Math.min(windowWidth - spacing.lg * 2, 480)
  // 按目标像素反算 dp 宽度：原生像素 = dp × 密度，正好等于 EXPORT_WIDTH。
  // 旧方案在 2x 屏上只有 720px 原生像素，靠 captureRef 的 width 放大到 1080 是插值糊图
  // （view-shot 内部走 Bitmap.createScaledBitmap(filter=true)）；
  // 现在换一张按这个宽度渲染的副本，截图不做任何缩放。
  const exportWidthDp = EXPORT_WIDTH / PixelRatio.get()
  const ready = imagesReady && exportLaidOut
  useEffect(() => {
    readyRef.current = ready
  }, [ready])

  // 用 useFocusEffect 而不是 useEffect：从编辑页返回时详情页不会重新挂载，
  // 只在挂载时读一次库会一直显示编辑前的旧内容。
  // 依赖数组里只有 id，回调本身用 useCallback 固定，不会造成反复读库的循环。
  useFocusEffect(
    useCallback(() => {
      setCard(getCard(id))
      setPhotoMissing(getStorageHealth().missingPhotoCardIds.includes(id))
      setLoading(false)
    }, [id])
  )

  // 就绪门控的兜底：正常情况下 onLoad/onLayout 都会回调，这个计时器会被清掉。
  // 只有回调没来时才用到——宁可极端情况下截到空白，也不能让按钮永久禁用、整页点不动。
  useEffect(() => {
    // 未挂载副本时不需要兜底计时器，否则会凭空把就绪状态翻成 true，
    // 下一次导出就跳过等待直接截到空白。
    if (!exportMounted || ready) return
    const timer = setTimeout(() => {
      setImagesReady(true)
      setExportLaidOut(true)
    }, READY_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [exportMounted, ready])

  const onExportReadyChange = useCallback((value: boolean) => setImagesReady(value), [])

  // 等导出副本就绪。挂载由 setState 驱动，state 更新与 onLoad/onLayout 都是异步的，
  // 所以这里轮询同步镜像，最多等 READY_TIMEOUT_MS（上面的兜底计时器也会翻 ready）。
  const waitForReady = useCallback(async () => {
    const deadline = Date.now() + READY_TIMEOUT_MS
    while (!readyRef.current && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
    }
  }, [])

  /**
   * 挂上离屏导出副本 → 等它就绪 → 执行截图 → 卸载。
   * 无论成功失败都在 finally 里卸载并复位，保证下一次导出重新等就绪。
   */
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

  // 日出日落只算一次，预览与导出副本共用同一份结果和同一个 now：
  // 两处各自调 Date.now() 会让太阳点错开，同一张卡片的两张图不该有差异。
  // 卡片还没读出来时传空串，parseDisplayDate 会返回 null，弧线整条不渲染。
  const { sunTimes, now } = useSunTimes(card?.date ?? '')

  const captureCard = async (): Promise<string> => {
    const view = exportRef.current
    if (!view) {
      throw new Error('卡片尚未渲染完成，请稍后重试')
    }
    // 不传 width/height：导出副本的原生像素已经是 1080，再传一次只会让原生层重采样。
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
        const uri = await captureCard()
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
        const uri = await captureCard()
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: '分享卡片' })
      })
    } catch (e) {
      setErrorDialog({ title: '分享失败', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  const onEdit = () => {
    if (!card) return
    router.push(`/edit/${card.id}`)
  }

  const onDelete = () => {
    if (!card) return
    setDeleteVisible(true)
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
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* 照片丢了：正文照常显示，只在顶部加一条提示。
            不把卡片渲染成空白——用户还要看日期、天气和那句话。 */}
        {photoMissing && (
          <View style={styles.missingBar}>
            <Text style={styles.missingBarText}>照片丢失</Text>
          </View>
        )}
        {/* 显式给宽度并居中：ScrollView 的 content 默认 alignItems:'stretch'，
            宽屏上这层会被拉得比卡片宽，卡片就贴左、右边留白。 */}
        <View style={[styles.previewWrap, { width: cardWidth }]}>
          <CardView
            date={card.date}
            weather={card.weather}
            mood={card.mood}
            location={card.location}
            caption={card.caption}
            template={card.template}
            photos={card.photoPaths}
            width={cardWidth}
            sunTimes={sunTimes}
            now={now}
          />
        </View>
        {busy ? (
          <View style={styles.exportingBar}>
            <ActivityIndicator />
            <Text style={styles.exportingText}>
              {busy === 'share' ? '正在准备分享…' : busy === 'save' ? '正在导出…' : '正在准备图片…'}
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
            {/* 编辑入口：与「分享卡片」同为次要按钮，放在导出动作之后、
                删除之前——用户最常见的路径是先导出，改错字是次要操作，
                但绝不能和删除按钮挨在一起，避免误触。 */}
            <PressableScale style={styles.secondaryBtn} onPress={onEdit} accessibilityLabel="编辑卡片">
              <Text style={styles.secondaryText}>编辑卡片</Text>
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

      {/* 导出副本：只在点导出时挂载、截完立即卸载，避免常驻第二份完整卡片的开销。
          挪到视口外但仍然真实渲染，截的永远是这张。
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
          <CardView
            date={card.date}
            weather={card.weather}
            mood={card.mood}
            location={card.location}
            caption={card.caption}
            template={card.template}
            photos={card.photoPaths}
            width={exportWidthDp}
            sunTimes={sunTimes}
            now={now}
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

      {/* 删除确认。文案不写死照片张数：同一张照片可能被别的卡片共用，
          只有没人再引用时文件才会真的被删。 */}
      <Dialog
        visible={deleteVisible}
        title="删除卡片"
        message={card ? deleteCardConfirmText(card.photoPaths.length > 0) : undefined}
        actions={[
          { label: '取消', variant: 'plain' },
          {
            label: '删除',
            variant: 'danger',
            onPress: () => {
              if (!card) return
              void (async () => {
                await deleteCardWithPhotos(card.id)
                router.replace('history')
              })()
            },
          },
        ]}
        onRequestClose={() => setDeleteVisible(false)}
      />
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    backgroundColor: colors.canvas,
  },
  previewWrap: {
    alignSelf: 'center',
  },
  exportCopy: {
    position: 'absolute',
    // 挪出屏幕即可，不需要（也不能）隐藏：位置在布局里真实存在才能被截图。
    left: -9999,
    top: 0,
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
  /** 缺图提示条：正文照常显示，这里只说明照片没了 */
  missingBar: {
    alignSelf: 'center',
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerSoft,
  },
  missingBarText: {
    color: colors.danger,
    fontSize: fontSize.sm,
    fontWeight: '600',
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
}
