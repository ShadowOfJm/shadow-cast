import { describe, expect, it } from 'vitest';

import { CITIES, getCity } from './cities';
import { resolveLocation } from './location';

/**
 * 城市表的用例。
 *
 * 这张表是手写的 31 条常量，最容易出的错不是「算法不对」而是**数据敲错**：
 * id 重复（设置里存了某个 id，查出来是另一座城市）、坐标漏了负号或小数位错位
 * （日出日落偏几十分钟）、少一条让某个城市选不了。这些都不会抛异常，
 * 只会让弧线悄悄画错，所以在这里锁住。
 */

describe('CITIES', () => {
  it('共 31 个城市（直辖市 + 省会 + 常被单独提到的几个）', () => {
    expect(CITIES).toHaveLength(31);
  });

  it('id 与展示名都不重复', () => {
    // id 重复会让 getCity 永远只返回第一条，设置里选了另一座城市也算错
    expect(new Set(CITIES.map((city) => city.id)).size).toBe(CITIES.length);
    expect(new Set(CITIES.map((city) => city.name)).size).toBe(CITIES.length);
  });

  it('每个 id 都是非空的小写 ASCII 串（要进 settings 表当键）', () => {
    for (const city of CITIES) {
      expect(city.id).toMatch(/^[a-z]+$/);
      expect(city.name.length).toBeGreaterThan(0);
    }
  });

  it('坐标都落在中国范围内（纬度 18~54、经度 73~136）', () => {
    // 漏负号、小数点错位都会掉出这个范围，是最省事的整体体检
    for (const city of CITIES) {
      expect(city.latitude).toBeGreaterThanOrEqual(18);
      expect(city.latitude).toBeLessThanOrEqual(54);
      expect(city.longitude).toBeGreaterThanOrEqual(73);
      expect(city.longitude).toBeLessThanOrEqual(136);
    }
  });

  it('按拼音序排列（设置页直接按数组顺序展示，不再二次排序）', () => {
    const ids = CITIES.map((city) => city.id);
    expect(ids).toEqual([...ids].sort());
  });
});

describe('getCity', () => {
  it('已知 id 返回对应城市', () => {
    expect(getCity('beijing')).toEqual({
      id: 'beijing',
      name: '北京',
      latitude: 39.9042,
      longitude: 116.4074,
    });
  });

  it('每个 id 都能查回来（表与查找函数不脱节）', () => {
    for (const city of CITIES) {
      expect(getCity(city.id)).toEqual(city);
    }
  });

  it('未知 id / 空串仍返回 null；未设置时由 resolveLocation 兜底上海', () => {
    expect(getCity('atlantis')).toBeNull();
    expect(getCity('')).toBeNull();
    // 中文名不是 id，查不到才是对的
    expect(getCity('北京')).toBeNull();
    // 没设置过位置时按上海兜底并标 isDefault=true；兜底只发生在读取时，城市表本身不被污染
    expect(resolveLocation(null, null, null, null)).toEqual({
      latitude: 31.2304,
      longitude: 121.4737,
      isDefault: true,
    });
  });
});
