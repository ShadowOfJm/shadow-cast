import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { TOAST_DURATION_MS } from '../lib/feedback'
import type { ToastKind } from '../lib/feedback'
import { fontSize, radius, spacing, useTheme } from '../theme'
import type { ThemeColors } from '../theme'

/**
 * Toast 种类在这里 re-export 一份：
 * 第 4.4 节的契约要求 `export type ToastKind` 在 `Toast.tsx` 上可用
 * （调用方习惯从 UI 组件的入口拿类型，而不是从 lib 拿）。
 */
export type { ToastKind }

/** 淡入淡出时长（毫秒）。和 Dialog 的进场动画保持同一档节奏 */
const ANIM_DURATION = 160

/** 当前要显示的 Toast 内容（模块级，不走 React context） */
interface ToastState {
  message: string
  kind: ToastKind
}

type Listener = (state: ToastState | null) => void

/**
 * 模块级单例。
 *
 * 为什么不用 React context：`showToast()` 要能被**任意模块**调用——
 * 卡片服务、照片导入、备份恢复这些地方都不在组件树里，
 * 让它们都去拿 context 会逼出一堆 `useToast()` 钩子和 Provider 包裹。
 * 模块级订阅表最简单：一个模块级 state + 一个监听器列表。
 */
let current: ToastState | null = null
const listeners = new Set<Listener>()
/** 自动消失的定时器句柄 */
let timer: ReturnType<typeof setTimeout> | null = null

function emit() {
  for (const listener of listeners) {
    listener(current)
  }
}

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

/**
 * 显示一条 Toast。
 *
 * 连续调用时**后者覆盖前者**并重置计时器：
 * 例如「导入失败」之后紧接着「已保存」，用户只会看到最后一条，
 * 这比两条排队出现更符合直觉（也避免了旧提示把新提示顶掉后又突然冒出来）。
 */
export function showToast(message: string, kind: ToastKind = 'success'): void {
  current = { message, kind }
  emit()
  clearTimer()
  timer = setTimeout(() => {
    current = null
    timer = null
    emit()
  }, TOAST_DURATION_MS)
}

/**
 * Toast 宿主组件。
 *
 * 由 A6 挂到 `app/_layout.tsx` 的根节点下，整个 App 只有这一个实例。
 * 它订阅模块级单例，把状态画成底部的一条浮层。
 */
export function ToastHost(): JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  // state：模块级单例推过来的「当前这一条」（null 表示没有）
  const [state, setState] = useState<ToastState | null>(current)
  // shown：真正画出来的那一条。
  // 和 state 分开是为了让「消失」也有淡出动画：state 变 null 时先把 shown 留着，
  // 等淡出播完再把 shown 清掉。少了这一步，Toast 会「啪」一下就没了。
  const [shown, setShown] = useState<ToastState | null>(current)
  const opacity = useRef(new Animated.Value(0)).current
  // 当前正在跑的动画。新的动画开始前先把旧的停掉，
  // 否则「淡出还没播完就来了新 Toast」时，旧动画的回调会把新 Toast 一起收走。
  const animation = useRef<Animated.CompositeAnimation | null>(null)

  // 订阅：组件挂载时就注册，卸载时反注册。
  // 写在 useEffect 里而不是渲染期间，是为了不在渲染阶段改外部状态。
  useEffect(() => {
    const listener: Listener = (next) => {
      setState(next)
    }
    listeners.add(listener)
    // 挂载瞬间可能已经有 showToast 调过了（早于宿主渲染），补一次同步
    setState(current)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  useEffect(() => {
    animation.current?.stop()
    if (state) {
      // 新的一条：先把旧的淡出打断，直接换成新内容重新淡入
      setShown(state)
      opacity.setValue(0)
      animation.current = Animated.timing(opacity, {
        toValue: 1,
        duration: ANIM_DURATION,
        useNativeDriver: true,
      })
      animation.current.start()
      return
    }
    // 没有内容了：淡出，播完再把内容清空
    animation.current = Animated.timing(opacity, {
      toValue: 0,
      duration: ANIM_DURATION,
      useNativeDriver: true,
    })
    animation.current.start(({ finished }) => {
      // finished 为 false 说明被新的动画顶掉了，这时不能清空内容
      if (finished) setShown(null)
    })
  }, [state, opacity])

  return (
    <View style={styles.host} pointerEvents="none">
      {shown ? (
        <Animated.View
          style={[
            styles.toast,
            shown.kind === 'error' ? styles.toastError : styles.toastSuccess,
            { opacity },
          ]}
        >
          <Text style={styles.text}>{shown.message}</Text>
        </Animated.View>
      ) : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    // 底部留出安全距离，别贴着屏幕最下沿
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  toast: {
    maxWidth: '100%',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  toastSuccess: {
    backgroundColor: colors.ink,
  },
  toastError: {
    backgroundColor: colors.danger,
  },
  text: {
    color: colors.onInk,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  })
}
