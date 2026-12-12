import { describe, expect, it } from 'vitest';

import { CITIES } from './cities';
import { MINUTES_PER_DAY, computeSunTimes, sunProgress } from './sun';

/**
 * 日光计算的用例。
 *
 * **断言全部用绝对时刻（UTC ISO 字符串）**，不写「本地 4 点 45 分」：
 * `computeSunTimes()` 内部用 `Date.UTC(本地年, 本地月, 本地日)` 做基准，
 * 同一组「本地年月日」在任何时区下算出的时间戳完全一致（已用
 * TZ=Asia/Shanghai / UTC / America/New_York 三种时区实测比对，结果逐位相同），
 * 所以按 UTC 断言换机器不会红。反过来若按本地小时断言，换一台非东八区的机器就必红。
 *
 * 数值取自 NOAA 算法的实际输出，与气象台公布的日出日落误差在 1 分钟内，
 * 用例里给的容差是 2 分钟——留出算法本身的舍入余量，同时仍能抓住
 * 「漏掉 sin(纬度)sin(赤纬)」那类让白昼恒为 12 小时的经典 bug。
 */

const MINUTE = 60_000;

/** 把 epoch ms 换成 UTC ISO 串，方便和固定常量比对 */
function iso(ms: number): string {
  return new Date(ms).toISOString();
}

describe('computeSunTimes', () => {
  it('北京夏至：日出日落落在真实值 ±2 分钟内', () => {
    // 北京 2026-06-21：实际约 04:46 / 19:46（北京时间）= 2026-06-20T20:46Z / 2026-06-21T11:46Z
    const result = computeSunTimes(39.9042, 116.4074, new Date(2026, 5, 21));
    expect(result).not.toBeNull();
    expect(Math.abs(result!.sunrise - Date.parse('2026-06-20T20:46:00Z'))).toBeLessThan(2 * MINUTE);
    expect(Math.abs(result!.sunset - Date.parse('2026-06-21T11:46:00Z'))).toBeLessThan(2 * MINUTE);
  });

  it('北京冬至：日出日落落在真实值 ±2 分钟内', () => {
    // 北京 2026-12-21：实际约 07:32 / 16:52（北京时间）
    const result = computeSunTimes(39.9042, 116.4074, new Date(2026, 11, 21));
    expect(result).not.toBeNull();
    expect(Math.abs(result!.sunrise - Date.parse('2026-12-20T23:32:00Z'))).toBeLessThan(2 * MINUTE);
    expect(Math.abs(result!.sunset - Date.parse('2026-12-21T08:52:00Z'))).toBeLessThan(2 * MINUTE);
  });

  it('白昼时长按季节变化：北京夏至约 15 小时、冬至约 9.3 小时', () => {
    // 这条直接盯住「sin(纬度)·sin(赤纬) 项漏掉」的 bug ——
    // 漏掉后两项都会退化成 12 小时 07 分，季节差消失。
    const summer = computeSunTimes(39.9042, 116.4074, new Date(2026, 5, 21))!;
    const winter = computeSunTimes(39.9042, 116.4074, new Date(2026, 11, 21))!;
    expect(summer.daylightMinutes).toBeCloseTo(900.3, 0);
    expect(winter.daylightMinutes).toBeCloseTo(560.1, 0);
    // 夏至白昼必须比冬至长 4 小时以上（实际差约 5.7 小时）
    expect(summer.daylightMinutes - winter.daylightMinutes).toBeGreaterThan(240);
  });

  it('纬度越高冬至白昼越短（哈尔滨短于北京短于海口）', () => {
    const date = new Date(2026, 11, 21);
    const haikou = computeSunTimes(20.0444, 110.1999, date)!.daylightMinutes;
    const beijing = computeSunTimes(39.9042, 116.4074, date)!.daylightMinutes;
    const harbin = computeSunTimes(45.8038, 126.5349, date)!.daylightMinutes;
    expect(harbin).toBeLessThan(beijing);
    expect(beijing).toBeLessThan(haikou);
  });

  it('夏至海口白昼短于哈尔滨（和冬至方向相反）', () => {
    const date = new Date(2026, 5, 21);
    const haikou = computeSunTimes(20.0444, 110.1999, date)!.daylightMinutes;
    const harbin = computeSunTimes(45.8038, 126.5349, date)!.daylightMinutes;
    expect(harbin).toBeGreaterThan(haikou);
  });

  it('日照时长与日落减日出保持一致', () => {
    const result = computeSunTimes(31.2304, 121.4737, new Date(2026, 11, 21))!;
    expect(result.daylightMinutes).toBeCloseTo((result.sunset - result.sunrise) / MINUTE, 6);
    expect(result.sunset).toBeGreaterThan(result.sunrise);
  });

  it('日出可能落在基准日之前（东经 120° 以东 + 夏季），时间戳允许跨日', () => {
    // 乌鲁木齐东经 87.6°、夏季日出很晚，但北京这类东经 116° 的城市夏至
    // 日出（UTC）落在前一天的 20:45，实现里没有特判跨日，靠时间戳自然回退。
    const result = computeSunTimes(39.9042, 116.4074, new Date(2026, 5, 21))!;
    expect(iso(result.sunrise).slice(0, 10)).toBe('2026-06-20');
  });

  it('极夜返回 null（摩尔曼斯克冬至）', () => {
    // 68.96°N：冬至太阳整天不升起，cos(时角) > 1，不能算出一组假数据
    expect(computeSunTimes(68.9585, 33.0827, new Date(2026, 11, 21))).toBeNull();
  });

  it('极昼返回 null（摩尔曼斯克夏至）', () => {
    expect(computeSunTimes(68.9585, 33.0827, new Date(2026, 5, 21))).toBeNull();
  });

  it('纬度接近 90° 时返回 null 而不是 NaN', () => {
    // 分母 cos(纬度)·cos(赤纬) 趋近 0
    expect(computeSunTimes(89.9, 0, new Date(2026, 5, 21))).toBeNull();
  });

  it('参数非法时返回 null', () => {
    expect(computeSunTimes(91, 116, new Date(2026, 5, 21))).toBeNull();
    expect(computeSunTimes(-91, 116, new Date(2026, 5, 21))).toBeNull();
    expect(computeSunTimes(Number.NaN, 116, new Date(2026, 5, 21))).toBeNull();
    expect(computeSunTimes(39.9, Number.POSITIVE_INFINITY, new Date(2026, 5, 21))).toBeNull();
    expect(computeSunTimes(39.9, 116, new Date(Number.NaN))).toBeNull();
  });

  it('31 个内置城市都能算出当天的日出日落', () => {
    // 城市表里的经纬度若有笔误（少写小数点之类）会算出 null 或离谱值，
    // 这条把整张表都过一遍。中国境内任何城市都不该落到极昼极夜。
    for (const city of CITIES) {
      const result = computeSunTimes(city.latitude, city.longitude, new Date(2026, 5, 21));
      expect(result, `${city.name} 算不出日出日落`).not.toBeNull();
      expect(result!.daylightMinutes).toBeGreaterThan(600);
      expect(result!.daylightMinutes).toBeLessThan(MINUTES_PER_DAY);
    }
  });
});

describe('sunProgress', () => {
  const sunrise = Date.parse('2026-06-21T00:00:00Z');
  const sunset = Date.parse('2026-06-21T12:00:00Z');

  it('正午位置约 0.5 且是白天', () => {
    const result = sunProgress(Date.parse('2026-06-21T06:00:00Z'), sunrise, sunset);
    expect(result.progress).toBeCloseTo(0.5, 10);
    expect(result.isDaytime).toBe(true);
  });

  it('日出前钳到 0 且不是白天', () => {
    // 负进度会把圆点画到弧线外面
    const result = sunProgress(Date.parse('2026-06-20T22:00:00Z'), sunrise, sunset);
    expect(result).toEqual({ progress: 0, isDaytime: false });
  });

  it('日落后钳到 1 且不是白天', () => {
    const result = sunProgress(Date.parse('2026-06-21T15:00:00Z'), sunrise, sunset);
    expect(result).toEqual({ progress: 1, isDaytime: false });
  });

  it('恰好日出 / 日落时刻都算夜间（边界闭区间归到钳值）', () => {
    expect(sunProgress(sunrise, sunrise, sunset)).toEqual({ progress: 0, isDaytime: false });
    expect(sunProgress(sunset, sunrise, sunset)).toEqual({ progress: 1, isDaytime: false });
  });

  it('日落早于日出（数据坏了）时不给白天判断', () => {
    expect(sunProgress(Date.parse('2026-06-21T06:00:00Z'), sunset, sunrise)).toEqual({
      progress: 0,
      isDaytime: false,
    });
  });

  it('入参有 NaN 时返回安全值而不是 NaN', () => {
    // NaN 进度会让圆点画在 NaN 坐标上，整个弧线错位
    expect(sunProgress(Number.NaN, sunrise, sunset)).toEqual({ progress: 0, isDaytime: false });
    expect(sunProgress(sunrise, Number.NaN, sunset)).toEqual({ progress: 0, isDaytime: false });
    expect(sunProgress(sunrise, sunrise, Number.NaN)).toEqual({ progress: 0, isDaytime: false });
  });

  it('进度始终落在 0~1 之间', () => {
    const samples = [
      Date.parse('2026-06-20T00:00:00Z'),
      Date.parse('2026-06-21T03:00:00Z'),
      Date.parse('2026-06-21T09:00:00Z'),
      Date.parse('2026-06-22T00:00:00Z'),
    ];
    for (const now of samples) {
      const { progress } = sunProgress(now, sunrise, sunset);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(1);
    }
  });
});

describe('MINUTES_PER_DAY', () => {
  it('是 1440，arc.ts 用它换算弧线跨度', () => {
    expect(MINUTES_PER_DAY).toBe(1440);
  });
});
