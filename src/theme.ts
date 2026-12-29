/**
 * 全局设计 token 与主题上下文。
 * 所有界面颜色、间距、圆角、字号从这里取，不要在组件里写字面色值。
 * 颜色与投影按「用户偏好 + 系统配色」经 ThemeProvider / useTheme() 动态提供，
 * 不保留可变的全局 colors 入口（避免漏改或隐式 mutate）。
 * 模板专属配色（白/暗/拍立得）属于内容的一部分，仍留在 templates.ts。
 */
import { createContext, createElement, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { getSetting, setSetting } from './database'
import { THEME_MODE_KEY } from './lib/settingKeys'
import {
  darkColors,
  darkShadow,
  getThemeColors,
  getThemeShadow,
  lightColors,
  lightShadow,
  parseThemePreference,
  resolveThemeMode,
} from './lib/theme'
import type { ThemeColors, ThemeMode, ThemePreference, ThemeShadows } from './lib/theme'

export {
  darkColors,
  darkShadow,
  getThemeColors,
  getThemeShadow,
  lightColors,
  lightShadow,
  parseThemePreference,
  resolveThemeMode,
};
export type { ThemeColors, ThemeMode, ThemePreference, ThemeShadows };

/** 4 的倍数，保持垂直节奏一致 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const fontSize = {
  /** 说明、标签 */
  xs: 11,
  sm: 13,
  md: 15,
  lg: 16,
  xl: 22,
} as const;

/**
 * 行高与 fontSize 配套。中文正文比字号的 1.4 倍再宽一点才不会挤，
 * 数值沿用改动前卡片里的实际行高，避免这次只修排版的改动顺手改了观感。
 * 只列卡片实际用到的三档，新增档位跟着真实需要加。
 */
export const lineHeight = {
  sm: 20,
  md: 23,
  xl: 28,
} as const;

/** 底部标签栏高度，页面 contentContainerStyle 的 paddingBottom 要留出这个 + 安全区 */
export const TAB_BAR_HEIGHT = 58;

/**
 * 主题上下文。偏好持久化在 settings 表的 `THEME_MODE_KEY`，
 * 未设置 / 脏值一律按 'system' 处理；'system' 时跟随 useColorScheme()。
 */
export interface ThemeContextValue {
  /** 当前生效模式（浅色 / 深色） */
  mode: ThemeMode
  /** 用户偏好（跟随系统 / 浅色 / 深色） */
  preference: ThemePreference
  /** 系统当前配色，供设置页标注「当前系统：浅色 / 深色」 */
  systemScheme: ThemeMode
  colors: ThemeColors
  shadow: ThemeShadows
  /** 先落库再更新上下文；写库失败会抛错，界面不会显示假状态 */
  setPreference: (next: ThemePreference) => void
  /** 从 settings 表重读偏好（备份恢复后同步界面） */
  refreshPreference: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  // 惰性初始化只读一次库：settings 表是 key-value 表，加键无需迁移。
  // getSetting 内部会按需打开并迁移数据库，因此与 _layout 的 initDb() 顺序无关。
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    parseThemePreference(getSetting(THEME_MODE_KEY))
  )
  const rawScheme = useColorScheme()
  const systemScheme: ThemeMode = rawScheme === 'dark' ? 'dark' : 'light'
  const mode = resolveThemeMode(preference, rawScheme)
  const colors = getThemeColors(mode)
  const shadow = getThemeShadow(mode)

  const setPreference = useCallback((next: ThemePreference) => {
    // 先写库再改 state：写失败时抛给调用方提示，界面保持库里的真实值。
    setSetting(THEME_MODE_KEY, next)
    setPreferenceState(next)
  }, [])

  const refreshPreference = useCallback(() => {
    setPreferenceState(parseThemePreference(getSetting(THEME_MODE_KEY)))
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      preference,
      systemScheme,
      colors,
      shadow,
      setPreference,
      refreshPreference,
    }),
    [mode, preference, systemScheme, colors, shadow, setPreference, refreshPreference]
  )

  // 用 createElement 而不是 JSX：本文件保持 .ts 扩展名，所有既有 import 路径不动。
  return createElement(ThemeContext.Provider, { value }, children)
}

/** 取当前生效主题。必须在 ThemeProvider 内使用，避免任何组件退化到静态配色。 */
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) {
    throw new Error('useTheme 必须在 ThemeProvider 内使用')
  }
  return value
}
