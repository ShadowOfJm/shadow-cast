/**
 * 年度影子书的可选年份列表（纯函数，零 RN / expo 依赖）。
 *
 * 从卡片里收集出现过的年份，并入当前年，降序返回。
 * 当前年必须始终在列表里：这样清库后或年初还没记录时，年度书仍然能打开并显示空态，
 * 而不是因为「没有任何年份」白屏。
 */

import type { Card } from '../types'

export function collectYears(cards: Card[], nowYear: number): number[] {
  const years = new Set<number>([nowYear])
  for (const card of cards) {
    const y = Number(card.date.slice(0, 4))
    if (card.date.length >= 4 && !Number.isNaN(y)) years.add(y)
  }
  return [...years].sort((a, b) => b - a)
}
