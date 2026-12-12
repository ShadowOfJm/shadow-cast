/**
 * 日期纯函数。
 * 一律按设备本地时区算，不走 UTC，避免东八区以外出现差一天。
 */

export interface MonthGrid {
  /** 4 位年份 */
  year: number
  /** 0-based 月份，和 Date.getMonth() 对齐 */
  month: number
  /** 每周一行，周一为每周第一天；不足 7 个的位置补 null */
  rows: (number | null)[][]
}

/** 把 Date 格式化成 'YYYY-MM-DD'（本地时区，补零） */
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 卡片上展示用的日期拆成几段。
 *
 * 拆开是因为「2026 年 12 月 12 日」在 320dp 的卡片上按原来的 xl 字号排一行会顶到
 * 卡片边缘：完整中文日期比原来的 `2026-12-12` 长了将近一半。拆成「年」+「月日」+「星期」
 * 三段后，年和星期压成小字副行、月日仍用大字，版式不溢出且主次分明。
 */
export interface DisplayDateParts {
  /** 如 `2026 年` */
  year: string
  /** 如 `12 月 12 日` */
  monthDay: string
  /** 如 `周六`。卡片日期行右侧的小字用它 */
  weekdayShort: string
  /** 如 `星期六`。历史页列表用长格式，和卡片的紧凑格式区分开 */
  weekdayLong: string
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/

/**
 * 星期文案手写映射，**不用** `toLocaleDateString('zh-CN', { weekday: 'short' })`。
 *
 * 三个原因：一是它依赖运行时的 ICU 数据，node 与 Hermes 的 ICU 裁剪程度不同，
 * 同一份代码在 vitest 里和真机上可能给出不同的文案（甚至退回英文 `Sat`）；
 * 二是它只能拿到「短/长」两种档位，想同时要「周六」和「星期六」得调两次；
 * 三是手写数组能被单测逐项断言，不依赖运行环境的语言包。
 *
 * 下标与 `Date.getDay()` 对齐：0 是周日。
 */
const WEEKDAY_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const
const WEEKDAY_LONG = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

/**
 * 解析 `YYYY-MM-DD`，非法输入返回 null。
 *
 * 只做正则还不够：`2026-02-30` 能过正则也能过 1~31 的范围检查。所以再用
 * Date 回写一次——不存在的日子回写后字段会漂移（2 月 30 日变成 3 月 2 日），
 * 靠这个把假日期挡掉。
 *
 * 星期直接从这个已经构造好的 Date 上取 `getDay()`，不重新 `new Date(...)` 一遍：
 * 回写校验已经保证这个 Date 的年月日与入参一致，同一个实例取星期既省一次构造，
 * 也避免两处构造口径不一致（比如一处漏了 `month - 1`）时悄悄算错。
 */
export function parseDisplayDate(date: string): DisplayDateParts | null {
  const match = ISO_DATE_RE.exec(date.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const probe = new Date(year, month - 1, day)
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) {
    return null
  }
  const weekday = probe.getDay()
  return {
    year: `${match[1]} 年`,
    monthDay: `${month} 月 ${day} 日`,
    weekdayShort: WEEKDAY_SHORT[weekday],
    weekdayLong: WEEKDAY_LONG[weekday],
  }
}

/**
 * 把 `YYYY-MM-DD` 格式化成中文日期。两种用途，两种密度：
 *
 * - `'card'`：`12 月 12 日 · 周六`。卡片和导出的 PNG 用，省掉年份（卡片版式里
 *   年份是旁边的小字，由调用方自己拼），星期用「周六」这种紧凑写法。
 * - `'list'`：`2026 年 12 月 12 日 星期六`。历史页列表用，脱离卡片上下文后
 *   年份不能省，星期也写全，方便扫读。
 *
 * 月日沿用现有 `parseDisplayDate` 的空格风格（`12 月 12 日`）而不是文档示例里
 * 没空格的 `12月12日`：卡片的「年小字 + 月日大字」版式已经按带空格的版本调好了，
 * 改成无空格会让大字部分窄一截、和上方的照片边缘对不齐。
 *
 * 解析失败（空串、老数据格式、库里被手改过）时原样返回入参：
 * 一条坏数据不该让卡片或历史页白屏，宁可显示得难看。
 */
export function formatDisplayDate(date: string, style: 'card' | 'list' = 'card'): string {
  const parts = parseDisplayDate(date)
  if (!parts) return date.trim()
  if (style === 'list') {
    return `${parts.year} ${parts.monthDay} ${parts.weekdayLong}`
  }
  return `${parts.monthDay} · ${parts.weekdayShort}`
}

/**
 * `2026-12` → `2026 年 12 月`。历史页的分组标题用它。
 * 非法输入同样原样返回（空串就返回空串，调用方自己决定兜底文案）。
 */
export function formatMonthLabel(monthKey: string): string {
  const match = ISO_MONTH_RE.exec(monthKey.trim())
  if (!match) return monthKey.trim()
  const month = Number(match[2])
  if (month < 1 || month > 12) return monthKey.trim()
  return `${match[1]} 年 ${month} 月`
}

/** 年月日三项都相同才算同一天 */
export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/**
 * 算某个月的日历网格：周一开头，月初和月末不足的位置都补 null。
 *
 * 末尾必须补到 7 个：格子是 flex:1，末行不满 7 个时会被横向拉宽
 * （例如 31 天的月份末行 3 格，每格占 1/3 宽而不是 1/7），看起来和上面几行对不齐。
 */
export function buildMonthGrid(base: Date): MonthGrid {
  const year = base.getFullYear()
  const month = base.getMonth()
  // Date.getDay() 里周日是 0，先平移成 0=周一
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = []
  for (let i = 0; i < firstWeekday; i++) cells.push(null)
  for (let day = 1; day <= daysInMonth; day++) cells.push(day)
  while (cells.length % 7 !== 0) cells.push(null)
  const rows: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  return { year, month, rows }
}
