import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GestureResponderEvent, LayoutChangeEvent, PanResponderInstance } from 'react-native'
import { Animated, Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native'
import { getDisplayPhotoPath } from '../photo'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'
import { PressableScale } from './PressableScale'
import { SectionTitle } from './SectionTitle'

/**
 * 缩略图网格的几何常量。
 *
 * 6 / 10 不在 4 的倍数刻度上，是改动前就有的实际间距，这里提成常量是为了让
 * 「布局用的 margin」和「拖拽算落点用的步长」共用同一份数字——两处各写一份的话，
 * 改其中一个就会让落点整体偏移。
 */
const GRID_GAP_X = 6
const GRID_GAP_Y = 10
/** 每格宽度占容器宽度的比例，与布局里的 width:'30%' 必须一致 */
const ITEM_WIDTH_RATIO = 0.3

/** 长按判定时长。短于 200ms 容易和「点了没反应」混在一起，长于 350ms 显得迟钝 */
const LONG_PRESS_MS = 260
/** 长按判定期间允许的手指抖动（dp）。超过就认为用户是在滚列表，放弃长按 */
const MOVE_TOLERANCE = 8
/** 被拖项放大比例，配合投影表现「拿起来了」 */
const DRAG_SCALE = 1.06

export interface PhotoPickerProps {
  photos: string[]
  /** 上限张数，到顶后「添加照片」不再响应 */
  max: number
  onAdd: () => void
  onRemove: (p: string) => void
  /** 拖拽结束后的新顺序。父组件负责把它写回表单状态 */
  onReorder: (photos: string[]) => void
}

/** 网格里第 i 格左上角相对网格原点的坐标 */
function cellOrigin(index: number, size: number, columns: number): { x: number; y: number } {
  return {
    x: (index % columns) * (size + GRID_GAP_X),
    y: Math.floor(index / columns) * (size + GRID_GAP_Y),
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** 把 from 位置的元素挪到 to 位置，返回新数组（不改原数组） */
function moveItem(list: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list
  }
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

interface PhotoCellProps {
  path: string
  /** 已解析好的缩略图 uri（缩略图存在就指缩略图，否则原图）。由父组件算好，格子内不再同步 stat */
  thumbnailUri: string
  index: number
  /** 本格边长（dp）。0 表示网格还没测量出来 */
  size: number
  /** 本格当前所在格位的左上角坐标 */
  originX: number
  originY: number
  /** 本格是否正被拖拽 */
  dragging: boolean
  onRemove: (path: string) => void
  onDragStart: (index: number) => void
  onDragMove: (dx: number, dy: number) => void
  onDragEnd: () => void
}

/**
 * 单个缩略图格。
 *
 * 拆成独立组件是为了让每个格子持有自己的 Animated 值：被拖的那格要跟手，
 * 其余格子要在数组重排后从旧格位平滑滑到新格位，各自的状态互不干扰。
 *
 * 与 ScrollView 的手势冲突怎么解（本项最麻烦的地方，取舍都围绕它）：
 * - 缩略图在 ScrollView 里，若 `onStartShouldSetPanResponder` 直接返回 true，
 *   手指一碰缩略图就没法上下滚列表。所以起手一律不抢响应者。
 * - 长按用 `onTouchStart` 起计时器（触摸事件不看响应者归属，落在缩略图上就一定能收到），
 *   到点才置 `armed`；此后手指一移动，`onMoveShouldSetPanResponder` 返回 true
 *   把响应者从 ScrollView 抢过来（ScrollView 默认允许被抢），拖动不会被打断。
 * - 长按判定期间手指移动超过阈值就取消计时器，「在缩略图上滑一下」仍然是滚列表。
 * - 删除叉是缩略图的兄弟节点而不是子节点，见下面 JSX 的注释。
 */
const PhotoCell = memo(function PhotoCell(props: PhotoCellProps) {
  const { path, thumbnailUri, index, size, originX, originY, dragging, onRemove, onDragStart, onDragMove, onDragEnd } = props
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])

  // 跟手位移。用 setValue 直接写、不走动画：手指的每一帧就是目标位置。
  const translate = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current
  const scale = useRef(new Animated.Value(1)).current
  /** 上一次布局的格位，用来算「让位」动画的起点 */
  const lastOrigin = useRef({ x: originX, y: originY })
  /** 本次拖拽起点格位。整个拖拽期间不变，跟手位移以它为基准 */
  const dragStartOrigin = useRef({ x: 0, y: 0 })
  const armed = useRef(false)
  const [armedVisual, setArmedVisual] = useState(false)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchStart = useRef({ x: 0, y: 0 })

  // PanResponder 只创建一次，闭包里读不到最新 props，用 ref 转一手。
  // 在 effect 里更新而不是渲染期赋值，避免渲染期产生副作用。
  const latest = useRef({ index, originX, originY, onDragStart, onDragMove, onDragEnd })
  useEffect(() => {
    latest.current = { index, originX, originY, onDragStart, onDragMove, onDragEnd }
  })

  const disarm = useCallback(() => {
    if (armTimer.current) {
      clearTimeout(armTimer.current)
      armTimer.current = null
    }
    armed.current = false
    setArmedVisual(false)
  }, [])

  // PanResponder 只创建一次（每次渲染新建会丢掉手势状态），而闭包里读不到最新
  // props，所以回调统一走 latest.current 取当前值。
  const panRef = useRef<PanResponderInstance | null>(null)
  if (!panRef.current) {
    panRef.current = PanResponder.create({
      // 起手不抢响应者，否则缩略图上没法滚列表
      onStartShouldSetPanResponder: () => false,
      // 只有长按到点之后才接管
      onMoveShouldSetPanResponder: () => armed.current,
      // 接管后不再让出去，拖动中途被 ScrollView 抢走会让格子卡在半路
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        // 记下起点格位：重排会改变本格的自然位置，跟手位移必须相对起点算，
        // 否则格子会在重排的瞬间跳一下。
        dragStartOrigin.current = { x: latest.current.originX, y: latest.current.originY }
        translate.setValue({ x: 0, y: 0 })
        latest.current.onDragStart(latest.current.index)
      },
      onPanResponderMove: (_event, gesture) => {
        // 视觉位置 = 自然位置 + 位移 = 起点格位 + 手指位移
        translate.setValue({
          x: dragStartOrigin.current.x + gesture.dx - latest.current.originX,
          y: dragStartOrigin.current.y + gesture.dy - latest.current.originY,
        })
        latest.current.onDragMove(gesture.dx, gesture.dy)
      },
      onPanResponderRelease: () => {
        disarm()
        latest.current.onDragEnd()
      },
      // 被系统手势打断（来电、返回手势）也要收尾，否则格子会永远停在半路
      onPanResponderTerminate: () => {
        disarm()
        latest.current.onDragEnd()
      },
    })
  }

  const onTouchStart = (event: GestureResponderEvent) => {
    if (size <= 0) return
    const { pageX, pageY } = event.nativeEvent
    touchStart.current = { x: pageX, y: pageY }
    if (armTimer.current) clearTimeout(armTimer.current)
    armTimer.current = setTimeout(() => {
      armed.current = true
      setArmedVisual(true)
      Animated.spring(scale, { toValue: DRAG_SCALE, useNativeDriver: false, speed: 30, bounciness: 0 }).start()
    }, LONG_PRESS_MS)
  }

  const onTouchMove = (event: GestureResponderEvent) => {
    if (armed.current) return
    const { pageX, pageY } = event.nativeEvent
    // 长按还没到点手指就跑了：用户在滚列表，别再抢响应者
    if (
      Math.abs(pageX - touchStart.current.x) > MOVE_TOLERANCE ||
      Math.abs(pageY - touchStart.current.y) > MOVE_TOLERANCE
    ) {
      disarm()
    }
  }

  // 松手（含长按后没拖动就松手）时复位视觉。
  // 不能放在 onTouchEnd 里无条件做：拖拽结束时 onTouchEnd 与 onPanResponderRelease
  // 的先后顺序在两个平台上不一致，这里靠状态驱动更稳。
  useEffect(() => {
    if (dragging || armedVisual) return
    Animated.parallel([
      Animated.spring(translate, { toValue: { x: 0, y: 0 }, useNativeDriver: false, speed: 24, bounciness: 0 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: false, speed: 30, bounciness: 0 }),
    ]).start()
  }, [dragging, armedVisual, scale, translate])

  // 「让位」：数组重排后本格的自然位置变了，先把它摆回旧位置再动画回 0，
  // 这样其他格子看起来是被挤开的，而不是瞬间跳到新格位。
  useEffect(() => {
    const previous = lastOrigin.current
    lastOrigin.current = { x: originX, y: originY }
    // 被拖的那格由手势控制位移，让位动画会把它拽回去，必须跳过
    if (dragging) return
    if (previous.x === originX && previous.y === originY) return
    translate.setValue({ x: previous.x - originX, y: previous.y - originY })
    Animated.spring(translate, { toValue: { x: 0, y: 0 }, useNativeDriver: false, speed: 24, bounciness: 0 }).start()
  }, [originX, originY, dragging, translate])

  return (
    <Animated.View
      style={[
        styles.item,
        // 还没测量出宽度时退回布局里的 '30%'，避免首帧所有格子塌成 0 宽
        size > 0 ? { width: size, height: size } : null,
        dragging ? styles.itemElevated : null,
        { transform: [{ translateX: translate.x }, { translateY: translate.y }, { scale }] },
      ]}
    >
      {/* 拖拽区与删除叉是兄弟节点，不是父子：
          叉叠在上层，手指落在叉上时触摸目标是叉，拖拽区收不到 onTouchStart，
          长按计时器根本不会启动——「点删除」和「长按拖动」因此天然互斥。 */}
      <View
        style={styles.dragArea}
        {...panRef.current.panHandlers}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={disarm}
        onTouchCancel={disarm}
      >
        <Image source={{ uri: thumbnailUri }} style={styles.thumb} resizeMode="cover" />
      </View>
      <Pressable style={styles.deleteBtn} onPress={() => onRemove(path)} accessibilityLabel="删除这张照片">
        <Text style={styles.deleteIcon}>×</Text>
      </Pressable>
    </Animated.View>
  )
})

/**
 * 照片选择：分区标题（含已选张数）+ 添加入口 + 已选缩略图网格（带删除叉、长按拖拽排序）。
 * 取图/落盘由调用方负责，这里只管展示与回调。
 *
 * 拖拽期间顺序先存在本地 `order` 里，松手才通过 `onReorder` 交给父组件：
 * 每移动一格就回写父状态会让整页（含实时预览）跟着重渲染，拖动会掉帧。
 */
export const PhotoPicker = memo(function PhotoPicker({ photos, max, onAdd, onRemove, onReorder }: PhotoPickerProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [order, setOrder] = useState<string[]>(photos)
  const [gridWidth, setGridWidth] = useState(0)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  // 手势回调里要读最新的顺序/落点，state 在闭包里是旧值，同步一份到 ref。
  // orderRef 是拖拽期间的权威顺序，state 只负责渲染。
  const orderRef = useRef(order)
  const dragIndexRef = useRef<number | null>(null)
  const dragStartIndexRef = useRef(0)
  const photosKey = photos.join('|')

  // 缩略图 uri 按路径内容算一次：拖拽时 order 反复变，但每张图的真实显示路径不变。
  // 之前在每个格子里调 getDisplayPhotoPath（内部一次 File.exists stat），
  // 拖动时所有格子重渲染就会重复探测；这里以内容指纹为准预解析一次。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const thumbnailUris = useMemo(() => new Map(photos.map((p) => [p, getDisplayPhotoPath(p)])), [photosKey])

  // 父组件换了照片（新增 / 删除 / 换卡片）时以 props 为准。
  // 拖拽期间父组件的 photos 不变，所以这条不会在拖动中途把顺序打回去。
  useEffect(() => {
    orderRef.current = photos
    setOrder(photos)
    // 只认内容指纹：photos 是父组件每次渲染都会新建的数组，依赖引用会无限重设
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photosKey])

  const onGridLayout = useCallback((event: LayoutChangeEvent) => {
    setGridWidth(event.nativeEvent.layout.width)
  }, [])

  const size = gridWidth * ITEM_WIDTH_RATIO
  const strideX = size + GRID_GAP_X
  const strideY = size + GRID_GAP_Y
  // 每行几格按实际宽度算。因为每格都带 marginRight，n 格要占 n*(size+gap)，
  // 所以直接用宽度除步长；写死 3 在窄容器（容器 < 3*步长）上会让落点整体错位。
  const columns = size > 0 ? Math.max(1, Math.floor(gridWidth / strideX)) : 3

  const onDragStart = useCallback((index: number) => {
    dragStartIndexRef.current = index
    dragIndexRef.current = index
    setDragIndex(index)
  }, [])

  const onDragMove = useCallback(
    (dx: number, dy: number) => {
      const current = dragIndexRef.current
      const list = orderRef.current
      if (current === null || list.length === 0 || size <= 0) return
      // 用被拖项的中心点判定落点：只看左上角的话，手指移到下一格边缘时中心还在上一格
      const start = cellOrigin(dragStartIndexRef.current, size, columns)
      const centerX = start.x + dx + size / 2
      const centerY = start.y + dy + size / 2
      // 列号故意不夹到 [0, columns-1]：从行尾往右拖一格应该落到下一行开头，
      // 夹住会让「最后一列往右拖」完全没反应。最终目标索引再统一夹一次。
      const col = Math.floor(centerX / strideX)
      const row = Math.floor(centerY / strideY)
      const target = clamp(row * columns + col, 0, list.length - 1)
      if (target === current) return
      const next = moveItem(list, current, target)
      orderRef.current = next
      setOrder(next)
      dragIndexRef.current = target
      setDragIndex(target)
    },
    [columns, size, strideX, strideY]
  )

  const onDragEnd = useCallback(() => {
    if (dragIndexRef.current === null) return
    dragIndexRef.current = null
    setDragIndex(null)
    onReorder(orderRef.current)
  }, [onReorder])

  const dropHint = dragIndex !== null && size > 0 ? cellOrigin(dragIndex, size, columns) : null

  return (
    <>
      <SectionTitle>
        照片（{order.length}/{max}）
      </SectionTitle>
      <PressableScale style={styles.addBtn} onPress={onAdd} accessibilityLabel="添加照片">
        <Text style={styles.addText}>添加照片</Text>
      </PressableScale>
      {order.length > 1 && <Text style={styles.hint}>长按缩略图可拖动排序，第一张是主图</Text>}
      {order.length > 0 && (
        <View style={styles.grid} onLayout={onGridLayout}>
          {/* 插入位指示：被拖项被手指挪走后原格位是空的，补一个虚线框说明松手会落在这里 */}
          {dropHint && (
            <View
              pointerEvents="none"
              style={[styles.dropHint, { left: dropHint.x, top: dropHint.y, width: size, height: size }]}
            />
          )}
          {order.map((path, index) => {
            const origin = cellOrigin(index, size, columns)
            return (
              <PhotoCell
                key={path}
                path={path}
                thumbnailUri={thumbnailUris.get(path) ?? path}
                index={index}
                size={size}
                originX={origin.x}
                originY={origin.y}
                dragging={dragIndex === index}
                onRemove={onRemove}
                onDragStart={onDragStart}
                onDragMove={onDragMove}
                onDragEnd={onDragEnd}
              />
            )
          })}
        </View>
      )}
    </>
  )
})

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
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
  hint: {
    marginTop: spacing.sm,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: spacing.sm,
    // 插入位指示是绝对定位的，要相对网格定位
    position: 'relative',
  },
  item: {
    width: '30%',
    aspectRatio: 1,
    marginRight: GRID_GAP_X,
    marginBottom: GRID_GAP_Y,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  /** 拖拽中：抬起来的效果。用投影而不是改边框，避免格子尺寸在拖动时跳动 */
  itemElevated: {
    zIndex: 2,
    opacity: 0.94,
    // item 默认 overflow:'hidden' 是为了裁图片圆角，但那样会把投影也裁掉，
    // 抬起时临时放开；图片自己带圆角，不会溢出。
    overflow: 'visible',
    shadowColor: colors.ink,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  dragArea: {
    width: '100%',
    height: '100%',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: radius.sm,
  },
  dropHint: {
    position: 'absolute',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.muted,
    borderRadius: radius.sm,
    backgroundColor: colors.canvas,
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
}
