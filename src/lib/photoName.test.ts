import { describe, expect, it } from 'vitest';

import { bytesEqual, isSafePhotoName, splitName } from './photoName';

/**
 * 从 backup.ts 抽出的纯函数用例。
 *
 * `isSafePhotoName` 是「恢复外部备份时不会把文件写到 photos/ 外面」的唯一闸门，
 * 必须覆盖 `..`、隐藏目录（`.trash`）、缩略图后缀和 NUL 截断。
 */

describe('isSafePhotoName', () => {
  it('普通照片名安全', () => {
    expect(isSafePhotoName('1733-abc.jpg')).toBe(true);
    expect(isSafePhotoName('h-0123456789abcdef-xy.jpg')).toBe(true);
    expect(isSafePhotoName('照片-中文.jpg')).toBe(true);
  });

  it('空串 / . / .. 不安全', () => {
    expect(isSafePhotoName('')).toBe(false);
    expect(isSafePhotoName('.')).toBe(false);
    expect(isSafePhotoName('..')).toBe(false);
  });

  it('路径分隔符与 .. 段不安全（防止写到 photos/ 外面）', () => {
    expect(isSafePhotoName('../evil.jpg')).toBe(false);
    expect(isSafePhotoName('a/../evil.jpg')).toBe(false);
    expect(isSafePhotoName('sub/evil.jpg')).toBe(false);
    expect(isSafePhotoName('sub\\evil.jpg')).toBe(false);
  });

  it('回收站目录名不安全（点开头是保留项）', () => {
    expect(isSafePhotoName('.trash')).toBe(false);
    expect(isSafePhotoName('.hidden.jpg')).toBe(false);
  });

  it('缩略图后缀不安全（缩略图可由原图再生，不该写回）', () => {
    expect(isSafePhotoName('1733-abc.thumb.jpg')).toBe(false);
  });

  it('NUL 字节不安全（路径会被截断）', () => {
    expect(isSafePhotoName('abc\0.jpg')).toBe(false);
  });
});

describe('splitName', () => {
  it('按最后一个点拆主名与扩展名', () => {
    expect(splitName('photo.jpg')).toEqual({ base: 'photo', ext: '.jpg' });
    expect(splitName('a.b.c.jpg')).toEqual({ base: 'a.b.c', ext: '.jpg' });
  });

  it('点必须属于最后一段文件名', () => {
    expect(splitName('a.b/c')).toEqual({ base: 'a.b/c', ext: '' });
  });

  it('没有扩展名时 ext 为空', () => {
    expect(splitName('photo')).toEqual({ base: 'photo', ext: '' });
  });

  it('点开头的隐藏文件：点不算扩展名', () => {
    expect(splitName('.trash')).toEqual({ base: '.trash', ext: '' });
  });
});

describe('bytesEqual', () => {
  it('相同字节返回 true', () => {
    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(bytesEqual(new Uint8Array(), new Uint8Array())).toBe(true);
  });

  it('长度不同返回 false', () => {
    expect(bytesEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });

  it('长度相同但内容不同返回 false', () => {
    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 9, 3]))).toBe(false);
  });
});
