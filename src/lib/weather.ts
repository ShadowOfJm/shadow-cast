/**
 * 天气的展示层映射。
 *
 * 数据库里存的仍然是中文字符串（晴 / 多云 / …），这里只负责「给人看」的那一层：
 * 加图标不动库里的值，所以老卡片升级后自动带上图标，不需要迁移数据。
 */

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
