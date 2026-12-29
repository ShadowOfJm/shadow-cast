import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { fontSize, lineHeight, radius, spacing, useTheme } from '../theme'
import type { ThemeColors, ThemeShadows } from '../theme'

export interface DialogAction {
  /** 按钮文字 */
  label: string
  /**
   * 点击回调。为空时按钮仍然渲染（当「取消」用），
   * 点下去等同于关闭弹窗。
   */
  onPress?: () => void
  /**
   * 按钮样式：
   * - `primary`：浅灰底 + 描边 + 深字（默认，主操作）
   * - `danger`：危险色浅底 + 危险色字（删除类）
   * - `plain`：透明底 + 次要色字（取消）
   */
  variant?: 'primary' | 'danger' | 'plain'
}

export interface DialogProps {
  /** 是否显示。false 时整个组件不渲染任何东西 */
  visible: boolean
  /** 标题，必填 */
  title: string
  /** 正文说明，可选 */
  message?: string
  /** 底部按钮，右对齐。至少给一个「取消」 */
  actions: DialogAction[]
  /** 返回键 / 点遮罩 / 按按钮后的关闭回调（由调用方把 visible 置回 false） */
  onRequestClose?: () => void
}

/** 进出场动画时长（毫秒）。160ms 足够被注意到，又不至于打断操作 */
const ANIM_DURATION = 160
/** 进场时的缩放起点，出场回到这个值 */
const SCALE_FROM = 0.96

/**
 * 自绘弹窗，替代系统 `Alert.alert`。
 *
 * 为什么不用 `Alert.alert`：系统弹窗的样式跟着系统走（Android 上尤其突兀），
 * 和 App 自己的白底 + 圆角 + 深字的视觉完全不在一个体系里，
 * 而且它的按钮顺序/文案长度在不同厂商 ROM 上不可控。
 *
 * 这里用 RN 的 `Modal`（`transparent` + `animationType="none"`）当容器，
 * 淡入淡出与缩放全部自己用 `Animated` 做——不引新依赖，
 * 也比 `animationType="fade"` 多了缩放这一层，弹窗不会「凭空出现/消失」。
 */
export function Dialog({ visible, title, message, actions, onRequestClose }: DialogProps) {
  const { colors, shadow } = useTheme()
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow])
  // shown 与 visible 分离：visible 变 false 时先播完出场动画，再把 shown 置回 false 卸载。
  // 少了这一层，关闭就是硬切——进场有 160ms 缩放，消失却没有过渡（见 Toast 的同款做法）。
  const [shown, setShown] = useState(visible)
  const opacity = useRef(new Animated.Value(0)).current
  const scale = useRef(new Animated.Value(SCALE_FROM)).current
  // 当前正在跑的动画。新动画开始前先停掉旧的，
  // 否则「出场还没播完就重新打开」时旧动画的回调会把刚打开的弹窗一起关掉。
  const animation = useRef<Animated.CompositeAnimation | null>(null)

  useEffect(() => {
    animation.current?.stop()
    if (visible) {
      // 每次变成可见都重播一次进场动画：动画值要手动复位，
      // 否则第二次打开时弹窗会直接以最终状态出现，没有淡入。
      setShown(true)
      opacity.setValue(0)
      scale.setValue(SCALE_FROM)
      animation.current = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: ANIM_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: ANIM_DURATION,
          useNativeDriver: true,
        }),
      ])
      animation.current.start()
      return
    }
    // 收起：先播反向动画（淡出 + 缩回），播完再卸载。
    // finished 为 false 说明被新的进场动画顶掉，这时不能把 shown 清掉，
    // 否则刚重新打开的弹窗会立刻消失。
    animation.current = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: ANIM_DURATION,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: SCALE_FROM,
        duration: ANIM_DURATION,
        useNativeDriver: true,
      }),
    ])
    animation.current.start(({ finished }) => {
      if (finished) setShown(false)
    })
  }, [visible, opacity, scale])

  // requestClose 只通知调用方把 visible 置回 false；真正的卸载交给上面的出场动画。
  const requestClose = () => {
    onRequestClose?.()
  }

  const onActionPress = (action: DialogAction) => {
    action.onPress?.()
    // 按钮点完就收起弹窗，省得调用方每个按钮都要自己写一遍 setVisible(false)
    requestClose()
  }

  // 出场动画播完前不卸载：连 Modal 都还挂着，保证缩放/淡出能被看见。
  if (!shown) return null

  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      // Android 物理返回键
      onRequestClose={requestClose}
    >
      <View style={styles.root}>
        {/* 遮罩单独一层 Pressable：卡片在它上面，点卡片不会冒泡到遮罩 */}
        <Pressable style={styles.mask} onPress={requestClose} accessibilityLabel="关闭弹窗" />
        <Animated.View style={[styles.card, { opacity, transform: [{ scale }] }]}>
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          {actions.length > 0 ? (
            <View style={styles.actions}>
              {actions.map((action, index) => (
                <Pressable
                  key={`${action.label}-${index}`}
                  style={[styles.action, actionStyle(action.variant, styles)]}
                  onPress={() => onActionPress(action)}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <Text style={[styles.actionText, actionTextStyle(action.variant, styles)]}>
                    {action.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  )
}

/** 按钮底色 / 描边 */
function actionStyle(variant: DialogAction['variant'], styles: ReturnType<typeof makeStyles>) {
  if (variant === 'danger') return styles.actionDanger
  if (variant === 'plain') return styles.actionPlain
  return styles.actionPrimary
}

/** 按钮文字颜色 */
function actionTextStyle(variant: DialogAction['variant'], styles: ReturnType<typeof makeStyles>) {
  if (variant === 'danger') return styles.actionTextDanger
  if (variant === 'plain') return styles.actionTextPlain
  return styles.actionTextPrimary
}

function makeStyles(colors: ThemeColors, shadow: ThemeShadows) {
  return StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  mask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    ...shadow.raised,
  },
  title: {
    fontSize: fontSize.lg,
    fontWeight: '700',
    color: colors.ink,
  },
  message: {
    marginTop: spacing.sm,
    fontSize: fontSize.md,
    lineHeight: lineHeight.md,
    color: colors.body,
  },
  actions: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  action: {
    marginLeft: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
  },
  actionPrimary: {
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionDanger: {
    backgroundColor: colors.dangerSoft,
  },
  actionPlain: {
    backgroundColor: 'transparent',
  },
  actionText: {
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  actionTextPrimary: {
    color: colors.ink,
  },
  actionTextDanger: {
    color: colors.danger,
  },
  actionTextPlain: {
    color: colors.muted,
  },
  })
}
