/**
 * 反馈类纯逻辑：Toast 种类、表单校验文案、删除确认文案、字节格式化。
 *
 * 为什么单独抽一个零依赖模块：本仓库的 vitest 跑在 `environment: 'node'`，
 * 一 import `react-native` 就会去解析 RN 0.88 的 Flow 语法入口直接语法错，
 * 所以组件里的逻辑都测不了。这里只放纯函数，组件（Dialog / Toast / FieldError）
 * 从这里取文案，保证「弹窗里的说法」和「单元测试断言的说法」是同一份。
 */

/** Toast 的两种状态：成功（深色底）与失败（危险色底） */
export type ToastKind = 'success' | 'error'

/** Toast 停留时长（毫秒）。2 秒足够读完一句话，又不至于挡住操作 */
export const TOAST_DURATION_MS = 2000

/**
 * 表单校验需要的输入。
 * 三个字段都是「可空」：新建页初始值就是空串，编辑页回填的旧数据也可能缺字段。
 */
export interface CardFormInput {
  weather?: string | null
  mood?: string | null
  caption?: string | null
}

/**
 * 表单校验结果：哪个字段错了就带哪个键。
 * 全对时返回空对象 `{}`，调用方用 `Object.keys(errors).length` 判断有没有错。
 */
export interface CardFormErrors {
  weather?: string
  mood?: string
  caption?: string
}

/**
 * 校验提示文案。
 *
 * 沿用改动前 `Alert.alert('请选择天气')` 的原话，只是从弹窗改成字段下方的内联红字，
 * 不重新措辞——用户已经认识这些字，换字反而要重新学一遍。
 */
export const VALIDATION_MESSAGES = {
  weather: '请选择天气',
  mood: '请选择心情',
  caption: '请填写一句话',
} as const

/**
 * 校验卡片表单。
 *
 * 一次返回全部出错的字段，页面可以同时把三处内联提示都点亮；
 * 展示顺序由调用方决定（约定仍是天气 → 心情 → 一句话）。
 *
 * 空值判定统一走 `trim()`：一句话全是空格也算没写，
 * 否则用户会看到「已保存」但卡片上是一句空白。
 */
export function validateCardForm(input: CardFormInput): CardFormErrors {
  const errors: CardFormErrors = {}
  if (!input.weather || !input.weather.trim()) {
    errors.weather = VALIDATION_MESSAGES.weather
  }
  if (!input.mood || !input.mood.trim()) {
    errors.mood = VALIDATION_MESSAGES.mood
  }
  if (!input.caption || !input.caption.trim()) {
    errors.caption = VALIDATION_MESSAGES.caption
  }
  return errors
}

/**
 * 删除卡片的确认文案。
 *
 * **不写死张数**：照片导入时按内容去重，同一张照片可能被多张卡片共用，
 * 删一张卡片不一定删得掉文件，所以只能承诺「不再被其他卡片使用的照片会一并删除」。
 *
 * `hasPhotos` 默认 true：不传参时给完整那一句（带照片的卡片是绝大多数情况）。
 * 卡片本来就没有照片时传 false，文案退化成「删除后无法恢复。」。
 */
export function deleteCardConfirmText(hasPhotos = true): string {
  return hasPhotos
    ? '不再被其他卡片使用的照片会一并删除，删除后无法恢复。'
    : '删除后无法恢复。'
}

/**
 * 把字节数格式化成「B / KB / MB」一档就够的短文案。
 *
 * 数据体检里显示的是「占用字节」，用户要看的是量级不是精确值，
 * 所以固定小数一位：1024 → `1.0 KB`，1536 → `1.5 KB`。
 *
 * 非法输入（负数、NaN、Infinity）统一回 `0 B`，
 * 免得体检面板上出现「-1 B」这种让人以为算错了的显示。
 */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${Math.round(n)} B`
  if (n < 1024 * 1024) {
    const kb = Math.round((n / 1024) * 10) / 10
    // 四舍五入后可能正好变成 1024.0 KB（比如 1048575 字节），这时升一档更符合直觉
    if (kb < 1024) return `${kb.toFixed(1)} KB`
    return `${(kb / 1024).toFixed(1)} MB`
  }
  const mb = Math.round((n / 1024 / 1024) * 10) / 10
  return `${mb.toFixed(1)} MB`
}
