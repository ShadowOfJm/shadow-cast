/**
 * 卡片短句的折行计算。纯函数、不依赖 RN，组件只负责把结果套到 Text 上。
 *
 * 输入框允许 80 字，而固定 3 行只装得下约 66 个汉字，多出来的部分会被
 * `numberOfLines` 静默吃掉——导出的 PNG 是成品，不能拿省略号兜底，
 * 所以这里按真实可用宽度算出需要几行，让组件把行数上限放到刚好够。
 */

/**
 * 半角只认 ASCII，其余一律按满宽算。
 * 中文、假名、emoji 在系统字体里都占约一个字宽，逐码点判断比查全角区间表更不容易漏；
 * 宁可估宽（多留一行空白也不影响观感），不能估窄（估窄就会截字）。
 */
const ASCII_MAX = 0x7f

/** ASCII 平均宽度约为字号的 0.6 倍，数字和小写字母都在这个量级。 */
const HALF_WIDTH_RATIO = 0.6

/** 行数上限。80 字在最窄的 320dp 卡片上（约 16 字/行）正好 5 行排完。 */
export const CAPTION_MAX_LINES = 5

export interface CaptionTextStyle {
  fontSize: number
  lineHeight: number
}

export interface CaptionFit extends CaptionTextStyle {
  numberOfLines: number
}

/**
 * 按字号逐字累加宽度，返回折行后需要的行数。
 *
 * 每行预留 `reserveChars` 个字宽的余量：字体实际 advance 可能比字号略宽
 * （尤其中英混排时），估算刚好卡满时真机会多折出一行、被 numberOfLines 截掉。
 * 少排一个字换来的是一行容错，成本只是个别短句多一行空白。
 */
export function measureCaptionLines(
  caption: string,
  contentWidth: number,
  fontSize: number,
  reserveChars = 1
): number {
  if (caption.length === 0) {
    return 1
  }
  const usable = contentWidth - fontSize * reserveChars
  if (usable <= 0) {
    return Number.MAX_SAFE_INTEGER
  }
  let lines = 1
  let used = 0
  for (const char of caption) {
    if (char === '\n') {
      lines += 1
      used = 0
      continue
    }
    const charWidth = char.charCodeAt(0) <= ASCII_MAX ? fontSize * HALF_WIDTH_RATIO : fontSize
    if (used + charWidth > usable) {
      lines += 1
      used = charWidth
    } else {
      used += charWidth
    }
  }
  return lines
}

/**
 * 从大到小试字号，返回第一个能在 maxLines 行内排完的方案。
 * 字号档位由调用方从 theme token 里给，组件不写字面值。
 */
export function fitCaption(
  caption: string,
  contentWidth: number,
  options: readonly CaptionTextStyle[],
  maxLines: number = CAPTION_MAX_LINES
): CaptionFit {
  for (const option of options) {
    const lines = measureCaptionLines(caption, contentWidth, option.fontSize)
    if (lines <= maxLines) {
      // 多给一行：numberOfLines 只是上限、不会撑高卡片，但能兜住估算与实际差半行的情况。
      return { ...option, numberOfLines: Math.min(lines + 1, maxLines) }
    }
  }
  // 最小字号仍排不完：退到行数上限。80 字上限下只有极窄屏才可能走到这里。
  const fallback = options[options.length - 1]
  return { ...fallback, numberOfLines: maxLines }
}
