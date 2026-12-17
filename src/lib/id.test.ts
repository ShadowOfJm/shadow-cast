import { describe, expect, it } from 'vitest';

import { makeId, randomSuffix } from './id';

/**
 * 本地主键的用例。
 *
 * 主键进 SQLite 的 `cards.id`（TEXT PRIMARY KEY），格式坏了会撞主键、
 * 也会让「详情页按 id 查卡片」的路由参数解析异常。只校验格式与分布，
 * 不校验具体值（值来自 Math.random）。
 */

/** v4 UUID 的标准形状：8-4-4-4-12，第三段以 4 开头，第四段首字符是 8/9/a/b */
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('makeId', () => {
  it('输出符合 v4 UUID 形状', () => {
    expect(makeId()).toMatch(UUID_V4_RE);
  });

  it('长度固定 36、四段分隔符在固定位置', () => {
    const id = makeId();
    expect(id).toHaveLength(36);
    expect(id[8]).toBe('-');
    expect(id[13]).toBe('-');
    expect(id[18]).toBe('-');
    expect(id[23]).toBe('-');
  });

  it('版本位是 4、变体位落在 8/9/a/b', () => {
    // 这两位是 UUID 的语义标记；不写的话虽然能用，但任何校验库都会拒收
    for (let i = 0; i < 200; i++) {
      const id = makeId();
      expect(id[14]).toBe('4');
      expect('89ab').toContain(id[19]);
    }
  });

  it('连续生成 500 个不重复', () => {
    // 主键重复会直接违反 SQLite 的 PRIMARY KEY 约束，保存卡片时抛异常
    const ids = new Set<string>();
    for (let i = 0; i < 500; i++) {
      ids.add(makeId());
    }
    expect(ids.size).toBe(500);
  });

  it('全小写十六进制（与库里已有数据一致，避免大小写混排）', () => {
    // 大小写混排会让「同一张卡片」在字符串比较时被判成两条（和照片路径判等是同一类坑）
    for (let i = 0; i < 50; i++) {
      const id = makeId();
      expect(id).toBe(id.toLowerCase());
      expect(id).toMatch(/^[0-9a-f-]+$/);
    }
  });
});

describe('randomSuffix', () => {
  it('输出 6 位小写 36 进制串（文件名避让段的固定形状）', () => {
    for (let i = 0; i < 100; i++) {
      expect(randomSuffix()).toMatch(/^[0-9a-z]{6}$/);
    }
  });

  it('连续生成的重复概率可忽略（避让时最多试 20 次）', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      seen.add(randomSuffix());
    }
    expect(seen.size).toBeGreaterThan(490);
  });
});
