import { describe, expect, it } from 'vitest'
import type { Card } from '../types'
import { collectYears } from './annualYears'

function card(date: string): Card {
  return {
    id: `id-${Math.random().toString(36).slice(2)}`,
    date,
    weather: '晴',
    mood: '😊 开心',
    location: '',
    caption: '',
    template: 'minimal',
    photoPaths: [],
    createdAt: 0,
  }
}

describe('collectYears', () => {
  it('没有卡片时仍包含当前年', () => {
    expect(collectYears([], 2026)).toEqual([2026])
  })

  it('收集卡片年份并入当前年，去重后降序', () => {
    const cards = [
      card('2024-03-01'),
      card('2026-01-01'),
      card('2024-12-31'),
      card('2025-07-15'),
    ]
    expect(collectYears(cards, 2026)).toEqual([2026, 2025, 2024])
  })

  it('当前年早于卡片年份时仍纳入列表并降序排', () => {
    expect(collectYears([card('2028-01-01'), card('2027-01-01')], 2026)).toEqual([2028, 2027, 2026])
  })

  it('短日期与非数字年份被忽略，不污染可选列表', () => {
    const cards = [card('2025-01-01'), card('202'), card('abcd-01-01'), card('')]
    expect(collectYears(cards, 2026)).toEqual([2026, 2025])
  })
})
