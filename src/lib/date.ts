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
 * 卡片上展示用的日期拆成两段。
 *
 * 拆开是因为「2026 年 12 月 12 日」在 320dp 的卡片上按原来的 xl 字号排一行会顶到
 * 卡片边缘：完整中文日期比原来的 `2026-12-12` 长了将近一半。拆成「年」+「月日」
 * 两段后，年可以压成小字副行，月日仍然用大字，版式不溢出且主次分明。
 */
export interface DisplayDateParts {
  /** 如 `2026 年` */
  year: string
  /** 如 `12 月 12 日` */
  monthDay: string
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/

/**
 * 解析 `YYYY-MM-DD`，非法输入返回 null。
 *
 * 只做正则还不够：`2026-02-30` 能过正则也能过 1~31 的范围检查。所以再用
 * Date 回写一次——不存在的日子回写后字段会漂移（2 月 30 日变成 3 月 2 日），
 * 靠这个把假日期挡掉。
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
  return { year: `${match[1]} 年`, monthDay: `${month} 月 ${day} 日` }
}

/**
 * `2026-12-12` → `2026 年 12 月 12 日`。
 *
 * 解析失败（空串、老数据格式、库里被手改过）时原样返回入参：
 * 一条坏数据不该让卡片或历史页白屏，宁可显示得难看。
 */
export function formatDisplayDate(date: string): string {
  const parts = parseDisplayDate(date)
  return parts ? `${parts.year} ${parts.monthDay}` : date.trim()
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
