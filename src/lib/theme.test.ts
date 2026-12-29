import { describe, expect, it } from 'vitest'
import { THEME_MODE_KEY } from './settingKeys'
import {
  darkColors,
  darkShadow,
  getThemeColors,
  getThemeShadow,
  lightColors,
  lightShadow,
  parseThemePreference,
  resolveThemeMode,
} from './theme'

/** WCAG 相对亮度与对比度，用来守住两套 token 的可读性。 */
function relativeLuminance(hex: string): number {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((part) => parseInt(part, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

describe('主题 token', () => {
  it('浅色与深色拥有完全一致的键集合，覆盖原有全部 token', () => {
    const keys = [
      'ink',
      'body',
      'muted',
      'surface',
      'canvas',
      'border',
      'danger',
      'dangerSoft',
      'onInk',
      'overlay',
    ].sort()
    expect(Object.keys(lightColors).sort()).toEqual(keys)
    expect(Object.keys(darkColors).sort()).toEqual(keys)
  })

  it('getThemeColors 按模式返回对应 token，且不返回同一个可变对象', () => {
    expect(getThemeColors('light')).toBe(lightColors)
    expect(getThemeColors('dark')).toBe(darkColors)
    expect(getThemeColors('light')).not.toBe(getThemeColors('dark'))
  })

  it('两套投影键集合一致，深色投影更收敛', () => {
    expect(Object.keys(lightShadow).sort()).toEqual(['card', 'raised'])
    expect(Object.keys(darkShadow).sort()).toEqual(['card', 'raised'])
    expect(getThemeShadow('light')).toBe(lightShadow)
    expect(getThemeShadow('dark')).toBe(darkShadow)
    expect(darkShadow.card.shadowOpacity).toBeLessThanOrEqual(lightShadow.card.shadowOpacity)
    expect(darkShadow.raised.shadowOpacity).toBeLessThanOrEqual(lightShadow.raised.shadowOpacity)
    expect(darkShadow.card.elevation).toBeLessThan(lightShadow.card.elevation)
    expect(darkShadow.raised.elevation).toBeLessThan(lightShadow.raised.elevation)
  })

  it('浅色主题的正文 / 主按钮 / 危险提示对比度合理', () => {
    expect(contrastRatio(lightColors.ink, lightColors.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(lightColors.body, lightColors.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(lightColors.onInk, lightColors.ink)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(lightColors.danger, lightColors.dangerSoft)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(lightColors.muted, lightColors.surface)).toBeGreaterThanOrEqual(2.5)
  })

  it('深色主题的正文 / 次要文字 / 危险提示对比度合理', () => {
    expect(contrastRatio(darkColors.ink, darkColors.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkColors.body, darkColors.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkColors.muted, darkColors.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkColors.onInk, darkColors.ink)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkColors.danger, darkColors.dangerSoft)).toBeGreaterThanOrEqual(4.5)
  })

  it('深色 token 与浅色 token 各自独立，不会互相污染', () => {
    expect(darkColors.surface).not.toBe(lightColors.surface)
    expect(darkColors.onInk).not.toBe(lightColors.onInk)
  })
})

describe('主题偏好解析', () => {
  it('settings 键名为 themeMode', () => {
    expect(THEME_MODE_KEY).toBe('themeMode')
  })

  it('只接受 system / light / dark，缺键或脏值回退 system', () => {
    expect(parseThemePreference('system')).toBe('system')
    expect(parseThemePreference('light')).toBe('light')
    expect(parseThemePreference('dark')).toBe('dark')
    expect(parseThemePreference(null)).toBe('system')
    expect(parseThemePreference(undefined)).toBe('system')
    expect(parseThemePreference('')).toBe('system')
    expect(parseThemePreference('DARK')).toBe('system')
    expect(parseThemePreference('auto')).toBe('system')
  })

  it('system 跟随系统配色，light / dark 锁定且不随系统变化', () => {
    expect(resolveThemeMode('system', 'dark')).toBe('dark')
    expect(resolveThemeMode('system', 'light')).toBe('light')
    expect(resolveThemeMode('system', null)).toBe('light')
    expect(resolveThemeMode('light', 'dark')).toBe('light')
    expect(resolveThemeMode('dark', 'light')).toBe('dark')
  })
})
