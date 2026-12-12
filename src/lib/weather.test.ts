import { describe, expect, it } from 'vitest';

import type { TemplateName } from '../types';
import {
  WEATHERS,
  WEATHER_ICONS,
  formatWeather,
  getWeatherEmoji,
  getWeatherGradient,
  weatherGradientBands,
} from './weather';

/**
 * 天气展示层与渐变的用例。
 *
 * 重点在「兜底不抛异常」：天气是用户可选、也可以留空的字段，
 * 而 `getWeatherGradient()` 的入参里 `template` 来自库里的老数据
 * （理论上可以是任何字符串，包括改名前的旧模板名）。
 * 这两处只要有一处抛异常，卡片渲染和导出 PNG 会整屏白。
 */

/** 三套模板名，与 `templates.ts` 的 TemplateName 一致 */
const TEMPLATES: TemplateName[] = ['minimal', 'dark', 'polaroid'];

describe('WEATHERS / WEATHER_ICONS', () => {
  it('8 种天气，顺序即表单里的展示顺序', () => {
    expect(WEATHERS).toEqual(['晴', '多云', '阴', '小雨', '大雨', '雪', '雾', '大风']);
  });

  it('每种天气都有图标（一一对应，不会少一个符号）', () => {
    for (const weather of WEATHERS) {
      expect(WEATHER_ICONS[weather], `${weather} 缺图标`).toBeTruthy();
    }
    expect(Object.keys(WEATHER_ICONS)).toHaveLength(WEATHERS.length);
  });
});

describe('getWeatherEmoji', () => {
  it('已知天气返回对应 emoji', () => {
    expect(getWeatherEmoji('晴')).toBe('☀️');
    expect(getWeatherEmoji('大雨')).toBe('🌧️');
  });

  it('未知天气返回空串，不抛异常', () => {
    // 返回空串而不是原样返回中文：调用方是「图标 + 中文」拼接，
    // 原样返回会拼出「龙卷风 龙卷风」
    expect(getWeatherEmoji('龙卷风')).toBe('');
    expect(getWeatherEmoji('')).toBe('');
    expect(getWeatherEmoji('sunny')).toBe('');
  });
});

describe('formatWeather', () => {
  it('已知天气是「图标 + 中文」', () => {
    expect(formatWeather('晴')).toBe('☀️ 晴');
    expect(formatWeather('雪')).toBe('❄️ 雪');
  });

  it('空天气返回空串（不留一个孤零零的图标）', () => {
    expect(formatWeather('')).toBe('');
  });

  it('未知天气原样返回中文，不抛异常', () => {
    // 图标缺失时至少让用户看到自己填的天气，而不是一片空白
    expect(formatWeather('龙卷风')).toBe('龙卷风');
  });
});

describe('getWeatherGradient', () => {
  it('每种天气 × 每套模板都有渐变，且 from / to 是合法 rgba', () => {
    for (const template of TEMPLATES) {
      for (const weather of WEATHERS) {
        const gradient = getWeatherGradient(weather, template);
        expect(gradient, `${template}/${weather} 缺渐变`).not.toBeNull();
        expect(gradient!.from).toMatch(/^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
        expect(gradient!.to).toMatch(/^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
      }
    }
  });

  it('底部 alpha 一律是 0（保住文字区对比度）', () => {
    // 底部留一点底色就会把 subColor 的对比度压到 WCAG AA 以下，见 weather.ts 的长注释
    for (const template of TEMPLATES) {
      for (const weather of WEATHERS) {
        expect(getWeatherGradient(weather, template)!.to).toMatch(/, 0\)$/);
      }
    }
  });

  it('暗色模板的 alpha 比亮色模板低（暗底上叠加是提亮，高了会洗成灰）', () => {
    const alpha = (rgba: string): number => Number(rgba.slice(0, -1).split(',').pop());
    for (const weather of WEATHERS) {
      const dark = alpha(getWeatherGradient(weather, 'dark')!.from);
      const minimal = alpha(getWeatherGradient(weather, 'minimal')!.from);
      expect(dark).toBeLessThan(minimal);
    }
  });

  it('空天气返回 null（调用方整层不渲染）', () => {
    // 新建页没选天气时带一块来路不明的颜色，用户会以为那是 bug
    expect(getWeatherGradient('', 'minimal')).toBeNull();
  });

  it('未知天气返回 null', () => {
    expect(getWeatherGradient('龙卷风', 'minimal')).toBeNull();
  });

  it('未知模板名返回 null 而不抛异常', () => {
    // 模板名来自库里的老数据，改名后可能对不上
    expect(getWeatherGradient('晴', 'film' as TemplateName)).toBeNull();
    expect(getWeatherGradient('晴', '' as TemplateName)).toBeNull();
  });

  it('不同天气的渐变不同（雪和雨不能长一个样）', () => {
    expect(getWeatherGradient('雪', 'minimal')!.from).not.toBe(getWeatherGradient('大雨', 'minimal')!.from);
    expect(getWeatherGradient('晴', 'minimal')!.from).not.toBe(getWeatherGradient('阴', 'minimal')!.from);
  });
});

describe('weatherGradientBands', () => {
  const gradient = { from: 'rgba(108, 148, 190, 0.42)', to: 'rgba(212, 228, 244, 0)' };

  it('切成指定段数，首段等于 from、末段等于 to', () => {
    const bands = weatherGradientBands(gradient, 4);
    expect(bands).toHaveLength(4);
    expect(bands[0]).toBe('rgba(108, 148, 190, 0.42)');
    expect(bands[3]).toBe('rgba(212, 228, 244, 0)');
  });

  it('alpha 沿高度加速衰减（第 2 段就已经掉到 from 的 1/4 以下）', () => {
    // 4 次幂衰减：t=1/3 时 falloff = (2/3)^4 ≈ 0.198 → alpha ≈ 0.083。
    // 线性衰减会是 0.28，文字区的对比度就保不住了。
    const bands = weatherGradientBands(gradient, 4);
    expect(bands[1]).toBe('rgba(143, 175, 208, 0.083)');
    expect(bands[2]).toBe('rgba(177, 201, 226, 0.005)');
  });

  it('RGB 线性插值，中间段落在两端之间', () => {
    const bands = weatherGradientBands(gradient, 4);
    // 第 2 段 R 通道 = 108 + (212-108)/3 ≈ 142.67 → 143
    expect(bands[1]).toContain('rgba(143, ');
  });

  it('count = 1 时只有 from', () => {
    expect(weatherGradientBands(gradient, 1)).toEqual(['rgba(108, 148, 190, 0.42)']);
  });

  it('count <= 0 时钳到 1 段，不返回空数组', () => {
    // 返回空数组会让整层渐变消失（卡片上看起来像背景没渲染）
    expect(weatherGradientBands(gradient, 0)).toHaveLength(1);
    expect(weatherGradientBands(gradient, -3)).toHaveLength(1);
  });

  it('count 有小数时向下取整', () => {
    expect(weatherGradientBands(gradient, 4.9)).toHaveLength(4);
  });

  it('输出始终是合法 rgba 字符串', () => {
    for (const count of [1, 2, 3, 7, 24, 48]) {
      for (const band of weatherGradientBands(gradient, count)) {
        expect(band).toMatch(/^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
      }
    }
  });

  it('解析失败时退回纯色，而不是返回空数组', () => {
    const broken = { from: 'not-a-color', to: 'also-not' };
    const bands = weatherGradientBands(broken, 3);
    expect(bands).toEqual(['not-a-color', 'not-a-color', 'not-a-color']);
  });

  it('段数越多相邻段颜色差越小（导出副本要更多段才不出横条）', () => {
    const alphaOf = (band: string): number => Number(band.slice(0, -1).split(',').pop());
    const coarse = weatherGradientBands(gradient, 8);
    const fine = weatherGradientBands(gradient, 48);
    expect(alphaOf(fine[0]) - alphaOf(fine[1])).toBeLessThan(alphaOf(coarse[0]) - alphaOf(coarse[1]));
  });
});
