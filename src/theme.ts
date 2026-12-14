/**
 * 全局设计 token。
 * 所有界面颜色、间距、圆角、字号从这里取，不要在组件里写字面色值。
 * 模板专属配色（白/暗/拍立得）属于内容的一部分，仍留在 templates.ts。
 */

export const colors = {
  /** 主文字、深色按钮底色 */
  ink: '#14141f',
  /** 正文，比 ink 浅一档 */
  body: '#3c3c4a',
  /** 次要文字、占位符、未选中图标 */
  muted: '#9a9aa8',
  /** 卡片、导航栏底色 */
  surface: '#ffffff',
  /** 页面底色，用于和白色卡片拉开层次 */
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
 * 卡片投影。iOS 用 shadow*，Android 用 elevation，
 * 两者写在一起，RN 会各自忽略不认识的字段。
 */
export const shadow = {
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
