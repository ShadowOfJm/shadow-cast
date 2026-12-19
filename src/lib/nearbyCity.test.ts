import { describe, expect, it } from 'vitest';

import { NEARBY_CITIES } from '../data/nearbyCities';
import { findNearestCity, formatGpsLocation, haversineKm } from './nearbyCity';

/**
 * 离线城市名匹配的用例。
 *
 * 这段代码把 GPS 坐标翻成「深圳附近」给人看，最容易出的错不是算法错，而是：
 * 城市表数据敲错（名字/坐标对不上）、把远在境外的人硬说成「XX附近」、
 * 坏坐标（NaN/空串）被当成有效值显示成「NaN附近」。这些都不会抛异常，
 * 只会给出一句看起来正常、其实是假的话，所以在这里锁住。
 */

describe('haversineKm', () => {
  it('同一个点距离为 0', () => {
    expect(haversineKm(39.9042, 116.4074, 39.9042, 116.4074)).toBeCloseTo(0, 6);
  });

  it('北京到上海约 1067km（量级校验，锁住球面公式没写反）', () => {
    // 纬度差约 10°（≈1110km），经度差约 5°（但纬度 35° 处经度 1° 只有 ~91km）
    const d = haversineKm(39.9042, 116.4074, 31.2304, 121.4737);
    expect(d).toBeGreaterThan(1000);
    expect(d).toBeLessThan(1150);
  });

  it('高纬度地区经度距离会缩水（Haversine 比平面近似准）', () => {
    // 赤道附近 1° 经度 ≈111km，北纬 60° 只有 ≈55.8km
    const equator = haversineKm(0, 0, 0, 1);
    const highLat = haversineKm(60, 0, 60, 1);
    expect(equator).toBeGreaterThan(110);
    expect(highLat).toBeLessThan(60);
  });
});

describe('findNearestCity', () => {
  it('城市表非空、每个条目坐标合法', () => {
    expect(NEARBY_CITIES.length).toBeGreaterThan(250);
    for (const [name, lat, lon] of NEARBY_CITIES) {
      expect(name.length).toBeGreaterThan(0);
      expect(lat).toBeGreaterThanOrEqual(18);
      expect(lat).toBeLessThanOrEqual(54);
      expect(lon).toBeGreaterThanOrEqual(73);
      expect(lon).toBeLessThanOrEqual(136);
    }
  });

  it('几个代表性坐标能命中正确城市', () => {
    // 用城市表里的中心点反查自己，必须命中自己——锁住数据没串行
    for (const expected of ['深圳', '北京', '上海', '成都', '乌鲁木齐', '海口']) {
      const entry = NEARBY_CITIES.find(([name]) => name === expected);
      expect(entry).toBeDefined();
      const [, lat, lon] = entry!;
      expect(findNearestCity(lat, lon)?.name).toBe(expected);
    }
  });

  it('非法坐标返回 null', () => {
    expect(findNearestCity(Number.NaN, 116)).toBeNull();
    expect(findNearestCity(91, 0)).toBeNull();
    expect(findNearestCity(0, 181)).toBeNull();
  });
});

describe('formatGpsLocation', () => {
  it('在城市中心附近显示「XX附近（定位）」', () => {
    expect(formatGpsLocation('22.5433', '114.0912')).toBe('深圳附近（定位）');
    expect(formatGpsLocation('31.2304', '121.4737')).toBe('上海附近（定位）');
  });

  it('离所有城市都很远（境外）退回经纬度，不硬套城市名', () => {
    // 纽约：最近的中国城市必然上万公里，不能显示成「XX附近」
    const text = formatGpsLocation('40.7128', '-74.0060');
    expect(text).toContain('（定位）');
    expect(text).toContain('40.71°N');
    expect(text).toContain('74.01°W');
    expect(text).not.toContain('附近');
  });

  it('坐标缺失 / 非数字 / 超范围都返回 null，界面不冒充定位', () => {
    expect(formatGpsLocation(null, '116')).toBeNull();
    expect(formatGpsLocation('39.9', null)).toBeNull();
    expect(formatGpsLocation('abc', '116')).toBeNull();
    expect(formatGpsLocation('91', '116')).toBeNull();
    expect(formatGpsLocation('', '')).toBeNull();
  });

  it('南纬西经标注正确，不出现「-33.87°N」这种读不通的写法', () => {
    const text = formatGpsLocation('-33.87', '-70.66'); // 圣地亚哥，境外
    expect(text).toContain('33.87°S');
    expect(text).toContain('70.66°W');
    expect(text).not.toContain('-');
  });
});
