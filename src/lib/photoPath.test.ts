import { describe, expect, it } from 'vitest';

import { THUMB_SUFFIX, getThumbnailPath } from './photoPath';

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
