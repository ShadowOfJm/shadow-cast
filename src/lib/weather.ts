/**
 * 天气的展示层映射。
 *
 * 数据库里存的仍然是中文字符串（晴 / 多云 / …），这里只负责「给人看」的那一层：
 * 加图标不动库里的值，所以老卡片升级后自动带上图标，不需要迁移数据。
 *
 * 天气语义色（渐变）也放这里，**不放进 templates.ts**：模板配色是「卡片身份」
 * （白/暗/拍立得三选一，用户显式选的），天气色是「当天的氛围」（客观描述），
 * 两者语义不同，混在一起会让模板文件变成配色垃圾场。
 */

import type { TemplateName } from '../types'

/**
 * 表单里可选的天气。顺序即用户在 ChipRow 里看到的顺序。
 * `WEATHER_ICONS` 必须与它一一对应：新增天气要同时补一条图标，
 * 否则那个选项在卡片上会少一个符号。
 */
export const WEATHERS: string[] = ['晴', '多云', '阴', '小雨', '大雨', '雪', '雾', '大风'];

export const WEATHER_ICONS: Record<string, string> = {
  晴: '☀️',
  多云: '⛅',
  阴: '☁️',
  小雨: '🌦️',
  大雨: '🌧️',
  雪: '❄️',
  雾: '🌫️',
  大风: '💨',
};

/**
 * 未知天气返回空串，而不是原样返回中文。
 *
 * 三个调用点（预览 / 导出 PNG / 历史列表）都是把「图标 + 中文」拼成一段显示，
 * 返回空串只是少一个图标；原样返回会拼出「雪 雪」这种重复，反而更难看。
 * 空串也让调用方能用 `filter(Boolean)` 直接过滤掉。
 */
export function getWeatherEmoji(weather: string): string {
  return WEATHER_ICONS[weather] ?? '';
}

/**
 * 天气 chip 上显示的文案：图标 + 中文。
 * 空天气（新建时还没选）返回空串，不留下一个孤零零的图标。
 */
export function formatWeather(weather: string): string {
  if (!weather) {
    return '';
  }
  return [getWeatherEmoji(weather), weather].filter(Boolean).join(' ');
}

/** 一条渐变只有两个色标就够：天气氛围是「上暖下淡 / 上冷下亮」的单向过渡 */
export interface WeatherGradient {
  /** 卡片顶部色，rgba 字符串，alpha 已包含在内 */
  from: string
  /** 卡片底部色 */
  to: string
}

/**
 * 每种天气的语义色，按模板分三套。
 *
 * 为什么带 alpha：渐变是**叠在模板底色之上的半透明层**，不是替换底色。
 * `templates.ts` 里的 `backgroundColor` 是模板身份的一部分（极简白/暗色/拍立得），
 * 必须始终透出来；天气只负责给这层底色染上一点当天的光。
 *
 * 为什么 `to` 的 alpha 一律是 0：卡片下半部是文字区（日期、天气/心情/地点、短句），
 * 而 `subColor`（#8a8a94）在极简白/拍立得上的基线对比度只有 3.4:1，本来就贴着
 * WCAG AA 的边缘。只要底部留一点点底色，这行字就会继续往下掉（实测留 0.10~0.16
 * 时最差被压到 2.95:1）。把底部淡到全透明，文字区的对比度就和改动前**完全一致**，
 * 而顶部照片区的氛围浓度一点不减——氛围本来就该集中在上半部。
 * `to` 的 RGB 仍然有用：它决定中间几段往哪个方向偏移，避免整条渐变只有一个色相。
 *
 * 为什么 alpha 压得低（亮色模板 0.26~0.44、暗色模板 0.18~0.22）：可读性优先。
 * 暗色模板上叠加的其实是「提亮」，再高就会把暗色卡片洗成灰的。
 *
 * 为什么方向固定「顶部浓、底部淡」：天空在上、地面在下，这是人看天的直觉；
 * 反过来会让卡片看起来像从地上打上来的光。
 */
const WEATHER_GRADIENTS: Record<TemplateName, Record<string, WeatherGradient>> = {
  // 极简白：底色纯白，渐变可以稍微明显一点
  minimal: {
    // 晴天暖：清晨/黄昏的暖白
    晴: { from: 'rgba(255, 208, 138, 0.44)', to: 'rgba(255, 245, 224, 0)' },
    // 多云：灰蓝，有云但不阴
    多云: { from: 'rgba(172, 196, 226, 0.34)', to: 'rgba(238, 244, 252, 0)' },
    // 阴：比多云更灰、更冷，去掉蓝调
    阴: { from: 'rgba(150, 158, 172, 0.32)', to: 'rgba(234, 236, 240, 0)' },
    // 小雨：冷蓝
    小雨: { from: 'rgba(146, 180, 216, 0.38)', to: 'rgba(228, 238, 250, 0)' },
    // 大雨：同一色相压深一档，和「小雨」拉开层次
    大雨: { from: 'rgba(108, 148, 190, 0.42)', to: 'rgba(212, 228, 244, 0)' },
    // 雪：近白冷调，靠「亮」而不是「色」表达
    雪: { from: 'rgba(224, 238, 252, 0.44)', to: 'rgba(252, 254, 255, 0)' },
    // 雾：灰白，低饱和
    雾: { from: 'rgba(196, 202, 210, 0.36)', to: 'rgba(244, 246, 248, 0)' },
    // 大风：冷青，和雨天区分开（雨是蓝，风是青）
    大风: { from: 'rgba(154, 204, 206, 0.34)', to: 'rgba(234, 248, 248, 0)' },
  },
  // 暗色：底色 #14141f，渐变是「提亮 + 染色」，alpha 必须更低
  dark: {
    晴: { from: 'rgba(255, 186, 110, 0.18)', to: 'rgba(255, 214, 160, 0)' },
    多云: { from: 'rgba(150, 175, 215, 0.16)', to: 'rgba(190, 205, 235, 0)' },
    阴: { from: 'rgba(130, 138, 155, 0.18)', to: 'rgba(170, 176, 190, 0)' },
    小雨: { from: 'rgba(120, 160, 205, 0.20)', to: 'rgba(160, 190, 225, 0)' },
    大雨: { from: 'rgba(95, 140, 195, 0.22)', to: 'rgba(140, 175, 215, 0)' },
    雪: { from: 'rgba(200, 222, 245, 0.20)', to: 'rgba(235, 244, 255, 0)' },
    雾: { from: 'rgba(160, 168, 180, 0.18)', to: 'rgba(200, 205, 214, 0)' },
    大风: { from: 'rgba(130, 190, 195, 0.18)', to: 'rgba(175, 215, 218, 0)' },
  },
  // 拍立得：米色相纸 #fdfcf8，渐变要克制，否则失去相纸质感
  polaroid: {
    晴: { from: 'rgba(255, 206, 140, 0.26)', to: 'rgba(255, 242, 218, 0)' },
    多云: { from: 'rgba(186, 200, 218, 0.22)', to: 'rgba(246, 248, 250, 0)' },
    阴: { from: 'rgba(168, 174, 182, 0.22)', to: 'rgba(240, 240, 242, 0)' },
    小雨: { from: 'rgba(160, 188, 214, 0.24)', to: 'rgba(240, 246, 250, 0)' },
    大雨: { from: 'rgba(134, 168, 200, 0.26)', to: 'rgba(232, 240, 248, 0)' },
    雪: { from: 'rgba(232, 242, 252, 0.28)', to: 'rgba(255, 255, 255, 0)' },
    雾: { from: 'rgba(200, 204, 208, 0.24)', to: 'rgba(246, 246, 246, 0)' },
    大风: { from: 'rgba(170, 204, 204, 0.22)', to: 'rgba(244, 250, 250, 0)' },
  },
}

/**
 * 取某天气在某模板下的渐变。
 *
 * 空天气（新建时还没选）和未知天气都返回 `null` —— 调用方据此**整层不渲染**。
 * 返回一个「极淡的兜底渐变」会让新建页在没选天气时就带上一块说不清来路的颜色，
 * 用户会以为那是 bug。
 */
export function getWeatherGradient(weather: string, template: TemplateName): WeatherGradient | null {
  if (!weather) return null;
  const byTemplate = WEATHER_GRADIENTS[template];
  // 模板名来自库里的老数据，理论上可能是任何字符串；查不到就当作无渐变
  if (!byTemplate) return null;
  return byTemplate[weather] ?? null;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** 解析 `rgba(r, g, b, a)`。只认这一种格式：渐变配色表是自己写的，不需要通用 CSS 解析 */
function parseRgba(value: string): Rgba | null {
  const match = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(value.trim());
  if (!match) return null;
  const a = Number(match[4]);
  if (!Number.isFinite(a)) return null;
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a };
}

/**
 * alpha 沿高度的衰减指数。
 *
 * 为什么不线性插值：卡片下半部是文字区（日期、天气/心情/地点、短句），
 * 而 `subColor`（#8a8a94）在极简白/拍立得上的基线对比度只有 3.3~3.4:1，
 * 本来就贴着 WCAG AA 大字线的边缘。线性衰减时，天气最浓的「大雨」会把
 * 这行文字压到 2.21:1——实测数据（把 24 段色带合成到模板底色上逐段算对比度），
 * 属于肉眼可感的「灰字糊在色块上」。
 *
 * 取 4 次幂、并让 `to` 的 alpha 收到 0 之后：无照片卡片上文字区起点（t≈0.45）
 * 的对比度保留基线 96~98%（最差是极简白/大雨 3.28:1 vs 基线 3.42:1），
 * 而照片区仍有 41% 的顶部浓度（t=0.2）——氛围本来就该集中在照片那一段。
 *
 * 为什么不是更大的指数：4 以上文字区收益已经很小（97%→98%），
 * 但照片区浓度掉得很快，渐变会退化成「只有最顶上一条色带」。
 */
const ALPHA_FALLOFF_EXPONENT = 4;

/**
 * 把两色渐变切成 `count` 段，返回从顶到底每段的颜色。
 *
 * 为什么需要它：仓库没有渐变依赖（`expo-linear-gradient` 只在「纯 View 达不到观感」
 * 时才允许装），所以渐变是用一叠绝对定位的色块「拼」出来的。分段数由调用方按卡片
 * 尺寸决定——导出副本比预览宽一倍多，同样的段数在 PNG 上会显得更粗。
 *
 * RGB 在 sRGB 上直接插值（不转线性空间）：本项目渐变两端色相接近、alpha 又低，
 * 转空间带来的观感差异看不出来，不值得为此加几十行转换代码。
 * alpha 则按 ALPHA_FALLOFF_EXPONENT 加速衰减，理由见该常量的注释。
 */
export function weatherGradientBands(gradient: WeatherGradient, count: number): string[] {
  const from = parseRgba(gradient.from);
  const to = parseRgba(gradient.to);
  const safeCount = Math.max(1, Math.floor(count));
  // 解析失败时退回纯色，而不是返回空数组让整层消失
  if (!from || !to) return new Array<string>(safeCount).fill(gradient.from);
  const bands: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    // 最后一段必须精确落在 to 上，所以分母用 safeCount - 1；只有一段时直接取 from
    const t = safeCount === 1 ? 0 : i / (safeCount - 1);
    const r = Math.round(from.r + (to.r - from.r) * t);
    const g = Math.round(from.g + (to.g - from.g) * t);
    const b = Math.round(from.b + (to.b - from.b) * t);
    const falloff = Math.pow(1 - t, ALPHA_FALLOFF_EXPONENT);
    const a = to.a + (from.a - to.a) * falloff;
    // alpha 保留三位小数：色块之间差 0.001 肉眼看不出来，但省掉一长串浮点尾巴
    bands.push(`rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`);
  }
  return bands;
}
