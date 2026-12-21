/**
 * 「年度影子书」的统计层纯函数（零依赖，可测）。
 *
 * 为什么单独一个模块：年度书是「把已有卡片资产变成年度仪式」的视图层，
 * 它只读不算账——不写库、不碰 schema、不需要迁移，统计结果完全由
 * `listCards()` 的输出推导。放在 lib 里是因为它要被 vitest 在 node 环境
 * 直接跑，不能 import expo-* 或 react-native。
 *
 * 口径约定（和 App 其他部分保持一致）：
 * - 日期一律按设备本地时区，卡片 date 是 `YYYY-MM-DD` 定长格式；
 * - 天气分布按**卡片条数**计（一天多张卡各算一次），不是按去重天数；
 * - 心情分布同样按条数；
 * - 地点按出现次数，取前 5，次数相同的按首次出现顺序排；
 * - 连续天数（streak）按**有卡片的自然日**计算，跨月跨年都算。
 */

import type { Card } from '../types'
import { getWeatherEmoji } from './weather'

/** 一年最多展示几个地点（再多就成清单了，不是「影子落在哪」的感觉）。 */
export const MAX_LOCATION_ROWS = 5

export interface AnnualShadowStats {
  /** 统计的年份（卡片 date 的年份） */
  year: number
  /** 这一年有卡片的自然日数（去重） */
  activeDays: number
  /** 这一年卡片总条数 */
  cardCount: number
  /** 最长连续记录天数（自然日） */
  longestStreak: number
  /** 第一条卡片的日期（YYYY-MM-DD），没有卡片时为 null */
  firstDate: string | null
  /** 最后一条卡片的日期（YYYY-MM-DD），没有卡片时为 null */
  lastDate: string | null
  /** 天气分布：按条数降序，同次数按 WEATHERS 里的选项顺序 */
  weatherRows: { label: string; emoji: string; count: number }[]
  /** 心情分布：按条数降序，同次数按表单里的选项顺序 */
  moodRows: { label: string; count: number }[]
  /** 地点分布：出现次数降序，最多 MAX_LOCATION_ROWS 行 */
  locationRows: { label: string; count: number }[]
  /** 12 个月各自有卡片的条数，index 0 = 1 月 */
  monthlyCounts: number[]
}

/** 空年份的统计：全零，统计行留空，不抛错（年度书页要能渲染「今年还没有影子」）。 */
export function emptyAnnualStats(year: number): AnnualShadowStats {
  return {
    year,
    activeDays: 0,
    cardCount: 0,
    longestStreak: 0,
    firstDate: null,
    lastDate: null,
    weatherRows: [],
    moodRows: [],
    locationRows: [],
    monthlyCounts: new Array(12).fill(0),
  }
}

/**
 * 表单里心情的选项顺序（和 CardForm 的 MOODS 保持一致）。
 * 统计时按这个顺序做同次数排序，避免「😐 一般」和「😊 开心」同次数时
 * 顺序每次跑都变（对象键序不稳定）。
 */
const MOOD_ORDER = ['😊 开心', '😌 平静', '😢 低落', '🥰 幸福', '😐 一般', '🤔 思考']

/** 天气的选项顺序来自 weather.ts 的 WEATHERS，这里按它的顺序做同次数排序。 */
function weatherOrderIndex(label: string): number {
  const order = ['晴', '多云', '阴', '小雨', '大雨', '雪', '雾', '大风']
  const i = order.indexOf(label)
  return i === -1 ? order.length : i
}

/** 心情选项顺序的下标，未知心情排最后。 */
function moodOrderIndex(label: string): number {
  const i = MOOD_ORDER.indexOf(label)
  return i === -1 ? MOOD_ORDER.length : i
}

/** 只保留指定年份的卡片；date 不是合法 YYYY-MM-DD 的行直接跳过（坏数据不炸统计）。 */
function cardsOfYear(cards: Card[], year: number): Card[] {
  const re = /^(\d{4})-\d{2}-\d{2}$/
  const out: Card[] = []
  for (const card of cards) {
    const m = re.exec(card.date)
    if (m && Number(m[1]) === year) out.push(card)
  }
  return out
}

/** 从 `YYYY-MM-DD` 取月份下标（0-based）；非法返回 -1。 */
function monthIndexOf(date: string): number {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
  if (!m) return -1
  const month = Number(m[2])
  return month >= 1 && month <= 12 ? month - 1 : -1
}

/**
 * 算最长连续记录天数。
 *
 * 按自然日算：把有卡片的日期解析成纪元毫秒放进 Set，相邻两天差 86400000
 * 算连续。不用 Date 对象逐个 new（一年最多 366 个，Set + 一次遍历足够），
 * 也避免 getDate 跨月时的手写进位错误。
 */
function longestStreakOf(dates: string[]): number {
  const daySet = new Set<number>()
  for (const d of dates) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d)
    if (!m) continue
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
    daySet.add(t)
  }
  let best = 0
  for (const t of daySet) {
    // 只从「昨天没有卡片」的日子开始数，避免每个日子都从头扫一遍
    if (daySet.has(t - 86400000)) continue
    let len = 0
    let cur = t
    while (daySet.has(cur)) {
      len++
      cur += 86400000
    }
    if (len > best) best = len
  }
  return best
}

/**
 * 主入口：从全部卡片里算出指定年份的年度统计。
 *
 * 没有卡片的年份返回 `emptyAnnualStats(year)`，不抛错——年度书页要能
 * 渲染「今年还没有影子」的空态，而不是白屏。
 */
export function computeAnnualStats(cards: Card[], year: number): AnnualShadowStats {
  const yearCards = cardsOfYear(cards, year)
  if (yearCards.length === 0) {
    return emptyAnnualStats(year)
  }

  const dates = yearCards.map((c) => c.date)
  const daySet = new Set(dates)
  const sortedDates = [...daySet].sort()

  const weatherCounts = new Map<string, number>()
  const moodCounts = new Map<string, number>()
  const locationCounts = new Map<string, number>()
  const monthlyCounts = new Array(12).fill(0)

  for (const card of yearCards) {
    weatherCounts.set(card.weather, (weatherCounts.get(card.weather) ?? 0) + 1)
    moodCounts.set(card.mood, (moodCounts.get(card.mood) ?? 0) + 1)
    if (card.location.trim()) {
      locationCounts.set(card.location.trim(), (locationCounts.get(card.location.trim()) ?? 0) + 1)
    }
    const month = monthIndexOf(card.date)
    if (month >= 0) monthlyCounts[month]++
  }

  const weatherRows = [...weatherCounts.keys()]
    .map((label) => ({ label, emoji: getWeatherEmoji(label), count: weatherCounts.get(label) ?? 0 }))
    .sort((a, b) => b.count - a.count || weatherOrderIndex(a.label) - weatherOrderIndex(b.label))

  const moodRows = [...moodCounts.keys()]
    .map((label) => ({ label, count: moodCounts.get(label) ?? 0 }))
    .sort((a, b) => b.count - a.count || moodOrderIndex(a.label) - moodOrderIndex(b.label))

  const locationRows = [...locationCounts.keys()]
    .map((label) => ({ label, count: locationCounts.get(label) ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_LOCATION_ROWS)

  return {
    year,
    activeDays: daySet.size,
    cardCount: yearCards.length,
    longestStreak: longestStreakOf(dates),
    firstDate: sortedDates[0] ?? null,
    lastDate: sortedDates[sortedDates.length - 1] ?? null,
    weatherRows,
    moodRows,
    locationRows,
    monthlyCounts,
  }
}
