import { describe, expect, it } from 'vitest'
import type { Card } from '../types'
import { computeAnnualStats, emptyAnnualStats, MAX_LOCATION_ROWS } from './annualShadow'

/** 造一张卡片的快捷方式：只有 date/weather/mood/location 参与统计。 */
function card(partial: Partial<Card> & { date: string }): Card {
  return {
    id: `id-${Math.random().toString(36).slice(2)}`,
    weather: '晴',
    mood: '😊 开心',
    location: '',
    caption: '',
    template: 'minimal',
    photoPaths: [],
    createdAt: 0,
    ...partial,
  }
}

describe('computeAnnualStats', () => {
  it('空年份返回全零统计，不抛错', () => {
    const stats = computeAnnualStats([], 2026)
    expect(stats.year).toBe(2026)
    expect(stats.activeDays).toBe(0)
    expect(stats.cardCount).toBe(0)
    expect(stats.longestStreak).toBe(0)
    expect(stats.firstDate).toBeNull()
    expect(stats.lastDate).toBeNull()
    expect(stats.weatherRows).toEqual([])
    expect(stats.moodRows).toEqual([])
    expect(stats.locationRows).toEqual([])
    expect(stats.monthlyCounts).toEqual(new Array(12).fill(0))
  })

  it('emptyAnnualStats 与空年份结果一致', () => {
    expect(computeAnnualStats([], 2026)).toEqual(emptyAnnualStats(2026))
  })

  it('只统计指定年份，其他年份的卡片被过滤', () => {
    const cards = [
      card({ date: '2025-12-31', weather: '雪' }),
      card({ date: '2026-01-01', weather: '晴' }),
      card({ date: '2026-06-15', weather: '晴' }),
      card({ date: '2027-01-01', weather: '雾' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.cardCount).toBe(2)
    expect(stats.activeDays).toBe(2)
    expect(stats.firstDate).toBe('2026-01-01')
    expect(stats.lastDate).toBe('2026-06-15')
    expect(stats.weatherRows).toEqual([
      { label: '晴', emoji: '☀️', count: 2 },
    ])
  })

  it('同一天多张卡片：activeDays 按天去重，cardCount 按条数', () => {
    const cards = [
      card({ date: '2026-05-01', weather: '晴' }),
      card({ date: '2026-05-01', weather: '多云' }),
      card({ date: '2026-05-02', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.activeDays).toBe(2)
    expect(stats.cardCount).toBe(3)
  })

  it('天气分布按条数降序，同次数按 WEATHERS 选项顺序', () => {
    const cards = [
      card({ date: '2026-01-01', weather: '雪' }),
      card({ date: '2026-01-02', weather: '晴' }),
      card({ date: '2026-01-03', weather: '晴' }),
      card({ date: '2026-01-04', weather: '多云' }),
      card({ date: '2026-01-05', weather: '多云' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    // 晴/多云 各 2 条同次数，按选项顺序晴在前
    expect(stats.weatherRows.map((r) => r.label)).toEqual(['晴', '多云', '雪'])
    expect(stats.weatherRows[0]).toEqual({ label: '晴', emoji: '☀️', count: 2 })
  })

  it('心情分布按条数降序，同次数按表单选项顺序', () => {
    const cards = [
      card({ date: '2026-01-01', mood: '🥰 幸福' }),
      card({ date: '2026-01-02', mood: '😊 开心' }),
      card({ date: '2026-01-03', mood: '😊 开心' }),
      card({ date: '2026-01-04', mood: '🥰 幸福' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    // 开心/幸福 各 2 条，选项顺序里开心在前
    expect(stats.moodRows.map((r) => r.label)).toEqual(['😊 开心', '🥰 幸福'])
  })

  it('地点分布按次数降序，最多 MAX_LOCATION_ROWS 行，空地点不计', () => {
    const cards = [
      card({ date: '2026-01-01', location: '杭州' }),
      card({ date: '2026-01-02', location: '杭州' }),
      card({ date: '2026-01-03', location: '上海' }),
      card({ date: '2026-01-04', location: '' }),
      card({ date: '2026-01-05', location: '北京' }),
      card({ date: '2026-01-06', location: '广州' }),
      card({ date: '2026-01-07', location: '深圳' }),
      card({ date: '2026-01-08', location: '成都' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.locationRows).toEqual([
      { label: '杭州', count: 2 },
      { label: '上海', count: 1 },
      { label: '北京', count: 1 },
      { label: '广州', count: 1 },
      { label: '深圳', count: 1 },
    ])
    expect(stats.locationRows.length).toBeLessThanOrEqual(MAX_LOCATION_ROWS)
  })

  it('monthlyCounts：index 0 = 1 月，index 11 = 12 月', () => {
    const cards = [
      card({ date: '2026-01-05', weather: '晴' }),
      card({ date: '2026-01-06', weather: '晴' }),
      card({ date: '2026-02-10', weather: '晴' }),
      card({ date: '2026-12-31', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.monthlyCounts[0]).toBe(2)
    expect(stats.monthlyCounts[1]).toBe(1)
    expect(stats.monthlyCounts[11]).toBe(1)
    expect(stats.monthlyCounts[2]).toBe(0)
    expect(stats.monthlyCounts).toHaveLength(12)
  })

  it('最长连续天数跨月也算连续', () => {
    const cards = [
      card({ date: '2026-01-30', weather: '晴' }),
      card({ date: '2026-01-31', weather: '晴' }),
      card({ date: '2026-02-01', weather: '晴' }),
      card({ date: '2026-02-02', weather: '晴' }),
      card({ date: '2026-02-05', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.longestStreak).toBe(4)
  })

  it('中间断一天，连续天数从头算', () => {
    const cards = [
      card({ date: '2026-03-01', weather: '晴' }),
      card({ date: '2026-03-02', weather: '晴' }),
      card({ date: '2026-03-05', weather: '晴' }),
      card({ date: '2026-03-06', weather: '晴' }),
      card({ date: '2026-03-07', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.longestStreak).toBe(3)
  })

  it('2 月 29 日（闰年）能被正确解析，不漂移', () => {
    const cards = [
      card({ date: '2024-02-28', weather: '晴' }),
      card({ date: '2024-02-29', weather: '晴' }),
      card({ date: '2024-03-01', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2024)
    expect(stats.longestStreak).toBe(3)
    expect(stats.activeDays).toBe(3)
  })

  it('坏日期（非 YYYY-MM-DD）被跳过，不炸统计', () => {
    const cards = [
      card({ date: '2026-1-1', weather: '晴' }),
      card({ date: '2026-01-01', weather: '晴' }),
    ]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.cardCount).toBe(1)
    expect(stats.activeDays).toBe(1)
  })

  it('未知天气的 emoji 为空串，不抛错', () => {
    const cards = [card({ date: '2026-01-01', weather: '龙卷风' })]
    const stats = computeAnnualStats(cards, 2026)
    expect(stats.weatherRows[0].emoji).toBe('')
    expect(stats.weatherRows[0].label).toBe('龙卷风')
  })
})
