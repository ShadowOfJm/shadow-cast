/**
 * 主题 token 与偏好解析（纯函数，零 RN / expo 依赖）。
 *
 * 独立放在 `src/lib/` 是为了让 vitest 能在 node 环境直接校验两套 token 的
 * 键集合与对比度；`src/theme.ts` 只在这一层之上挂 React Context 与 hook。
 * 卡片模板配色（src/templates.ts）属于卡片内容，不在这里。
 */

export type ThemeMode = 'light' | 'dark';
/** 用户的三档外观偏好；未设置时按 'system' 处理。 */
export type ThemePreference = 'system' | ThemeMode;

/** 浅色 token：沿用原静态 colors，键集合是全 App 的视觉契约。 */
export const lightColors = {
  /** 主文字、主按钮底色 */
  ink: '#14141f',
  /** 正文，比 ink 浅一档 */
  body: '#3c3c4a',
  /** 次要文字、占位符、未选中图标 */
  muted: '#9a9aa8',
  /** 卡片、导航栏底色 */
  surface: '#ffffff',
  /** 页面底色，用于和卡片拉开层次 */
  canvas: '#f7f7f9',
  /** 分隔线、输入框边框 */
  border: '#e5e5ea',
  /** 危险操作（删除、清空） */
  danger: '#e5484d',
  /** 危险操作的浅色底，用于禁用态或背景 */
  dangerSoft: '#fdecec',
  /** 深色按钮上的文字 */
  onInk: '#ffffff',
  /** 弹窗遮罩。半透明深色，盖住底层页面又不至于全黑 */
  overlay: 'rgba(20,20,31,0.45)',
} as const;

export type ThemeColors = Readonly<Record<keyof typeof lightColors, string>>;

/**
 * 深色 token。标注 `ThemeColors` 让编译器守住「键集合与浅色完全一致」：
 * 少一个键、多一个键、拼错一个键都会当场报错，不会出现某个页面深色下漏色。
 *
 * 注意 ink 与 onInk 在深色下互换角色：ink 成为亮色主文字 / 主按钮底色，
 * onInk 则是落在亮色按钮上的深墨色文字。
 */
export const darkColors: ThemeColors = {
  ink: '#f2f2f7',
  body: '#d1d1dc',
  muted: '#8e8e9c',
  surface: '#1e1e28',
  canvas: '#12121a',
  border: '#33333f',
  danger: '#ff6369',
  dangerSoft: '#3a2026',
  onInk: '#12121a',
  overlay: 'rgba(0,0,0,0.65)',
};

/** 浅色投影。iOS 用 shadow*，Android 用 elevation，RN 会各自忽略不认识的字段。 */
export const lightShadow = {
  card: {
    shadowColor: '#14141f',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  raised: {
    shadowColor: '#14141f',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
} as const;

/** 深色投影：更收敛，避免在深色底上浮出一圈发灰的边框感。 */
export interface ThemeShadowEntry {
  readonly shadowColor: string
  readonly shadowOpacity: number
  readonly shadowRadius: number
  readonly shadowOffset: { readonly width: number; readonly height: number }
  readonly elevation: number
}

export type ThemeShadows = Readonly<Record<keyof typeof lightShadow, ThemeShadowEntry>>

export const darkShadow: ThemeShadows = {
  card: {
    shadowColor: '#000000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  raised: {
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
};

/** 按生效模式取完整颜色 token。 */
export function getThemeColors(mode: ThemeMode): ThemeColors {
  return mode === 'dark' ? darkColors : lightColors;
}

/** 按生效模式取投影 token。 */
export function getThemeShadow(mode: ThemeMode): ThemeShadows {
  return mode === 'dark' ? darkShadow : lightShadow;
}

/** 解析 settings 里的主题偏好；缺键或脏值都回退到 'system'，绝不抛错。 */
export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  return raw === 'system' || raw === 'light' || raw === 'dark' ? raw : 'system';
}

/**
 * 由「用户偏好 + 系统配色」算出当前生效模式。
 * 偏好为 light / dark 时锁定，为 system 时跟随系统；系统返回 null 按浅色处理。
 */
export function resolveThemeMode(
  preference: ThemePreference,
  systemScheme: string | null | undefined
): ThemeMode {
  if (preference !== 'system') return preference;
  return systemScheme === 'dark' ? 'dark' : 'light';
}
