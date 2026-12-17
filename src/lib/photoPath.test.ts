import { describe, expect, it } from 'vitest';

import {
  ORPHAN_GRACE_MS,
  THUMB_SUFFIX,
  getFileName,
  fileNameCandidates,
  getThumbnailPath,
  isReservedEntryName,
  isTrashExpired,
  makeTrashEntryName,
  parseTrashEntryName,
  parsePhotoPathsRaw,
} from './photoPath';

/**
 * 照片路径相关的纯逻辑用例。
 *
 * 这个文件是「用户丢照片」事故的三道防线，全部是零依赖纯函数，
 * 所以可以在 node 环境（vitest）里直接跑：
 *
 * 1. `parsePhotoPathsRaw` ——「解析失败」必须和「没有照片」分得开。
 *    这两个值在语义上**完全相反**：一个是「不知道」，一个是「确定没有」。
 *    一旦分不清，孤儿清扫就会把正在用的照片删掉。
 * 2. `isTrashExpired` —— 回收站宽限期（7 天）的过期判断。
 *    早删 = 用户丢照片（不可逆），晚删 = 多占几天磁盘（可接受）。
 * 3. `makeTrashEntryName` / `parseTrashEntryName` / `isReservedEntryName`
 *    —— 回收站不会变成黑洞，而且「什么时候进的回收站」是可追溯的。
 */

/**
 * 缩略图路径推导的用例。
 *
 * 这是「扩展名替换 + 幂等」这两条最容易写错的纯字符串逻辑：
 * 幂等坏了会叠出 `.thumb.thumb.jpg`（文件永远对不上，列表退回原图、
 * 删除时也删不干净）；扩展名判断坏了会把目录名里的点当扩展名。
 */

describe('getThumbnailPath', () => {
  it('把 .jpg 换成 .thumb.jpg', () => {
    expect(getThumbnailPath('file:///data/photos/1733-abc.jpg')).toBe(
      'file:///data/photos/1733-abc.thumb.jpg'
    );
  });

  it('只换最后一段的扩展名，不动目录里的点', () => {
    // 目录名带点（`/a.b/`）时若用 indexOf('.') 会切错位置
    expect(getThumbnailPath('file:///a.b/c.jpg')).toBe('file:///a.b/c.thumb.jpg');
    // 文件名里有点也要取**最后**一个
    expect(getThumbnailPath('a/b.c.jpg')).toBe('a/b.c.thumb.jpg');
  });

  it('已是缩略图时原样返回（幂等）', () => {
    const original = 'file:///data/photos/1733-abc.jpg';
    const once = getThumbnailPath(original);
    expect(getThumbnailPath(once)).toBe(once);
  });

  it('反复调用不会叠出 .thumb.thumb.jpg', () => {
    let path = 'file:///data/photos/1733-abc.jpg';
    for (let i = 0; i < 5; i++) {
      path = getThumbnailPath(path);
    }
    expect(path).toBe('file:///data/photos/1733-abc.thumb.jpg');
    expect(path).not.toContain('.thumb.thumb');
  });

  it('任意扩展名都替换成 .thumb.jpg（统一输出 JPEG 缩略图）', () => {
    // expo-image-manipulator 一律存 JPEG，缩略图后缀固定
    expect(getThumbnailPath('/x/A.PNG')).toBe('/x/A.thumb.jpg');
    expect(getThumbnailPath('/x/a.heic')).toBe('/x/a.thumb.jpg');
  });

  it('没有扩展名时追加后缀', () => {
    expect(getThumbnailPath('file:///x/1733-abc')).toBe('file:///x/1733-abc.thumb.jpg');
  });

  it('点出现在目录段而不是文件名时，按「无扩展名」处理', () => {
    // `file:///a.b/c` 里的 `.b` 属于目录，不能当扩展名切掉
    expect(getThumbnailPath('file:///a.b/c')).toBe('file:///a.b/c.thumb.jpg');
  });

  it('保持目录不变：缩略图与原图同目录', () => {
    // 启动清扫按 photos/ 目录列举文件名比对，跨目录会让缩略图被误判成孤儿
    const original = 'file:///data/photos/1733-abc.jpg';
    const dir = (p: string) => p.slice(0, p.lastIndexOf('/'));
    expect(dir(getThumbnailPath(original))).toBe(dir(original));
  });

  it('THUMB_SUFFIX 与输出后缀一致', () => {
    // photo.ts 里的目录列举用这个常量过滤缩略图，值漂移会让它漏判
    expect(THUMB_SUFFIX).toBe('.thumb.jpg');
    expect(getThumbnailPath('/x/a.jpg').endsWith(THUMB_SUFFIX)).toBe(true);
  });
});

describe('parsePhotoPathsRaw', () => {
  it('合法数组正常解析', () => {
    expect(parsePhotoPathsRaw('["a.jpg","b.jpg"]')).toEqual(['a.jpg', 'b.jpg']);
  });

  it('空数组是「确定没有照片」，不是「未知」', () => {
    // null = 未知（保守保留），[] = 确实没有照片（可以回收）
    expect(parsePhotoPathsRaw('[]')).toEqual([]);
    expect(parsePhotoPathsRaw('[]')).not.toBeNull();
  });

  it('JSON 解析失败返回 null（未知）', () => {
    // 这一条是本次改动的核心：原来这里静默返回 []，
    // 于是「解析失败」被当成「没有照片」，正在用的文件会被当孤儿删掉。
    expect(parsePhotoPathsRaw('not json')).toBeNull();
    expect(parsePhotoPathsRaw('["a.jpg"')).toBeNull();
    expect(parsePhotoPathsRaw('')).toBeNull();
  });

  it('非数组的合法 JSON 返回 null（未知）', () => {
    expect(parsePhotoPathsRaw('{"a":"b.jpg"}')).toBeNull();
    expect(parsePhotoPathsRaw('"a.jpg"')).toBeNull();
    expect(parsePhotoPathsRaw('42')).toBeNull();
    expect(parsePhotoPathsRaw('null')).toBeNull();
  });

  it('数组里有非字符串元素返回 null（未知）', () => {
    // 「部分已知」比「完全未知」更危险：按部分已知去删会精准删掉正在用的那张，
    // 所以整体按未知处理。
    expect(parsePhotoPathsRaw('["a.jpg",123]')).toBeNull();
    expect(parsePhotoPathsRaw('[null]')).toBeNull();
    expect(parsePhotoPathsRaw('[["nested"]]')).toBeNull();
  });

  it('未知与空的区分能被测试稳定地观察到', () => {
    // 回归防线：任何时候「解析失败」都不能再退化成 []。
    const broken = parsePhotoPathsRaw('{oops');
    expect(broken).toBeNull();
    expect(broken === null).toBe(true);
    expect(broken).not.toEqual([]);
  });
});

describe('getFileName', () => {
  it('取路径最后一段', () => {
    expect(getFileName('file:///data/photos/1733-abc.jpg')).toBe('1733-abc.jpg');
  });

  it('没有斜杠时整串就是文件名', () => {
    expect(getFileName('1733-abc.jpg')).toBe('1733-abc.jpg');
  });

  it('末尾有斜杠时得到空串（目录不是文件）', () => {
    expect(getFileName('file:///data/photos/')).toBe('');
  });

  it('百分号编码的文件名保持原样（编码由候选名函数处理）', () => {
    expect(getFileName('file:///data/photos/photo%20%E4%B8%AD.jpg')).toBe(
      'photo%20%E4%B8%AD.jpg'
    );
  });

  it('非 ASCII 文件名原样返回', () => {
    expect(getFileName('file:///data/photos/照片-中文.jpg')).toBe('照片-中文.jpg');
  });
});

describe('fileNameCandidates', () => {
  it('纯 ASCII 无编码时只有一个候选名', () => {
    expect(fileNameCandidates('file:///data/photos/1733-abc.jpg')).toEqual(['1733-abc.jpg']);
  });

  it('百分号编码：解码名优先，原样兜底', () => {
    expect(fileNameCandidates('file:///data/photos/photo%20%E4%B8%AD.jpg')).toEqual([
      'photo 中.jpg',
      'photo%20%E4%B8%AD.jpg',
    ]);
  });

  it('非 ASCII 输入不会被误解码', () => {
    expect(fileNameCandidates('file:///data/photos/照片-中文.jpg')).toEqual(['照片-中文.jpg']);
  });

  it('坏的百分号转义不抛错，只返回原样', () => {
    expect(fileNameCandidates('file:///data/photos/100%-broken.jpg')).toEqual([
      '100%-broken.jpg',
    ]);
  });
});

describe('isReservedEntryName', () => {
  it('回收站目录名被识别为保留项', () => {
    expect(isReservedEntryName('.trash')).toBe(true);
  });

  it('普通照片文件名不是保留项', () => {
    // 我们的文件名是 `<时间戳>-<随机>.jpg`，永远不会以点开头
    expect(isReservedEntryName('1733-abc.jpg')).toBe(false);
    expect(isReservedEntryName('h-0123456789abcdef-xy.jpg')).toBe(false);
    expect(isReservedEntryName('h-0123456789abcdef-xy.thumb.jpg')).toBe(false);
  });
});

describe('isTrashExpired', () => {
  const now = 1_700_000_000_000;

  it('宽限期是 7 天', () => {
    expect(ORPHAN_GRACE_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('刚进回收站的文件不过期', () => {
    expect(isTrashExpired(now - 1000, now)).toBe(false);
  });

  it('正好卡在 7 天的边界上还没过期', () => {
    // 用 `>` 而不是 `>=`：边界上多留一秒无所谓，早删一秒可能就是丢照片
    expect(isTrashExpired(now - ORPHAN_GRACE_MS, now)).toBe(false);
  });

  it('超过 7 天才过期', () => {
    expect(isTrashExpired(now - ORPHAN_GRACE_MS - 1, now)).toBe(true);
    expect(isTrashExpired(now - 30 * 24 * 60 * 60 * 1000, now)).toBe(true);
  });

  it('读不到修改时间时保留（不删）', () => {
    // 宁可多占一点磁盘，也不能因为读不到时间就把用户文件删了
    expect(isTrashExpired(null, now)).toBe(false);
    expect(isTrashExpired(Number.NaN, now)).toBe(false);
  });

  it('时间戳在将来（时钟被改过）时保留', () => {
    expect(isTrashExpired(now + 10 * 24 * 60 * 60 * 1000, now)).toBe(false);
  });
});

describe('makeTrashEntryName / parseTrashEntryName', () => {
  it('编进去的时间戳能被原样解析回来', () => {
    const name = makeTrashEntryName('1733-abc.jpg', 1_700_000_000_000);
    expect(name).toBe('t1700000000000_1733-abc.jpg');
    expect(parseTrashEntryName(name)).toEqual({
      originalName: '1733-abc.jpg',
      enteredAt: 1_700_000_000_000,
    });
  });

  it('保留原扩展名（缩略图推导还能认出它是个 jpg）', () => {
    // 名字后面加 `.1` 之类的话 `a.jpg.1` 就不再是 jpg
    const name = makeTrashEntryName('1733-abc.jpg', 1_700_000_000_000);
    expect(name.endsWith('.jpg')).toBe(true);
  });

  it('同一个原名在不同时间进回收站不会撞名', () => {
    // 时间戳前缀顺带解决了「同一张卡删了又导入又成孤儿」导致的撞名
    const a = makeTrashEntryName('1733-abc.jpg', 1_700_000_000_000);
    const b = makeTrashEntryName('1733-abc.jpg', 1_700_000_000_001);
    expect(a).not.toBe(b);
  });

  it('认不出来的名字退回「原样 + 时间未知」', () => {
    // 老版本移进来的文件没有时间戳前缀，此时调用方退回用 mtime 判断
    expect(parseTrashEntryName('1733-abc.jpg')).toEqual({
      originalName: '1733-abc.jpg',
      enteredAt: null,
    });
  });

  it('时间戳位数为奇数的怪名字也退回「时间未知」', () => {
    expect(parseTrashEntryName('t123_abc.jpg').enteredAt).toBeNull();
  });

  it('原文件名为空时退回「时间未知」', () => {
    expect(parseTrashEntryName('t1700000000000_')).toEqual({
      originalName: 't1700000000000_',
      enteredAt: null,
    });
  });
});
