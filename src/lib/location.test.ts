import { describe, expect, it } from 'vitest';

import { getCity } from './cities';
import { resolveLocation } from './location';

/**
 * 位置选择逻辑的用例。
 *
 * resolveLocation 是 useSunTimes 的唯一位置来源：'gps' 用存下的经纬度，
 * 其余模式查城市表，没设置过或 id 失效时按上海兜底。它只依赖城市表，
 * 不碰 SQLite / expo，所以能在 vitest 的 node 环境直接跑。
 */

describe('resolveLocation', () => {
  it('gps 模式：合法坐标字符串转成数字并返回', () => {
    expect(resolveLocation('gps', '39.9042', '116.4074', null)).toEqual({
      latitude: 39.9042,
      longitude: 116.4074,
      isDefault: false,
    });
  });

  it('gps 模式：优先于城市设置，即使存了 cityId 也用经纬度', () => {
    expect(resolveLocation('gps', '22.5431', '114.0579', 'beijing')).toEqual({
      latitude: 22.5431,
      longitude: 114.0579,
      isDefault: false,
    });
  });

  it('gps 模式：坐标两侧有空白也能解析，负坐标保留符号', () => {
    expect(resolveLocation('gps', ' -33.8688 ', ' 151.2093 ', null)).toEqual({
      latitude: -33.8688,
      longitude: 151.2093,
      isDefault: false,
    });
  });

  it('gps 模式：坐标缺失（null 或空串）返回 null', () => {
    expect(resolveLocation('gps', null, '116.4074', 'beijing')).toBeNull();
    expect(resolveLocation('gps', '39.9042', null, 'beijing')).toBeNull();
    expect(resolveLocation('gps', '', '116.4074', 'beijing')).toBeNull();
    expect(resolveLocation('gps', '39.9042', '   ', 'beijing')).toBeNull();
    expect(resolveLocation('gps', null, null, null)).toBeNull();
  });

  it('gps 模式：非数字 / 非有限值返回 null', () => {
    expect(resolveLocation('gps', 'abc', '116.4074', null)).toBeNull();
    expect(resolveLocation('gps', '39.9042', 'NaN', null)).toBeNull();
    expect(resolveLocation('gps', 'Infinity', '116.4074', null)).toBeNull();
    expect(resolveLocation('gps', '39.9042', '-Infinity', null)).toBeNull();
  });

  it('gps 模式：越界经纬度返回 null', () => {
    expect(resolveLocation('gps', '90.0001', '116.4074', null)).toBeNull();
    expect(resolveLocation('gps', '-90.0001', '116.4074', null)).toBeNull();
    expect(resolveLocation('gps', '39.9042', '180.0001', null)).toBeNull();
    expect(resolveLocation('gps', '39.9042', '-180.0001', null)).toBeNull();
  });

  it('手选城市：返回该城市坐标，isDefault=false', () => {
    expect(resolveLocation('city', null, null, 'beijing')).toEqual({
      latitude: 39.9042,
      longitude: 116.4074,
      isDefault: false,
    });
  });

  it('手选上海：是用户主动选的，isDefault=false', () => {
    expect(resolveLocation('city', null, null, 'shanghai')).toEqual({
      latitude: 31.2304,
      longitude: 121.4737,
      isDefault: false,
    });
  });

  it('从未设置（mode 与 cityId 都是 null）：返回上海并标 isDefault=true', () => {
    expect(resolveLocation(null, null, null, null)).toEqual({
      latitude: 31.2304,
      longitude: 121.4737,
      isDefault: true,
    });
  });

  it('mode 为 null 但有 cityId（老数据）：按手选城市算，不标默认', () => {
    expect(resolveLocation(null, null, null, 'guangzhou')).toEqual({
      latitude: 23.1291,
      longitude: 113.2644,
      isDefault: false,
    });
  });

  it('city 模式下 cityId 为空串：按上海兜底，isDefault=true', () => {
    expect(resolveLocation('city', null, null, '')).toEqual({
      latitude: 31.2304,
      longitude: 121.4737,
      isDefault: true,
    });
  });

  it('未知 city id：走上海兜底，isDefault=true', () => {
    expect(resolveLocation('city', null, null, 'atlantis')).toEqual({
      latitude: 31.2304,
      longitude: 121.4737,
      isDefault: true,
    });
  });

  it('兜底不污染城市表：getCity 对未知 id 仍返回 null', () => {
    expect(getCity('')).toBeNull();
    expect(getCity('atlantis')).toBeNull();
  });
});
