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
