import { describe, expect, it } from 'vitest';

import {
  TOAST_DURATION_MS,
  VALIDATION_MESSAGES,
  deleteCardConfirmText,
  formatBytes,
  validateCardForm,
} from './feedback';

/**
 * `feedback.ts` 的用例。
 *
 * 这个模块是「弹窗 / Toast / 内联错误」全部文案的唯一来源：
 * 组件从它取字，测试从它断言字。两者一旦漂移，用户看到的提示和
 * 文档里写的提示就对不上，所以每个字段、每个边界都要钉住。
 */

describe('validateCardForm', () => {
  it('三个字段都填了时返回空对象（没有任何错误）', () => {
    expect(validateCardForm({ weather: '晴', mood: '开心', caption: '今天真好' })).toEqual({});
  });

  it('只缺天气时只报天气', () => {
    const errors = validateCardForm({ weather: '', mood: '开心', caption: '今天真好' });
    expect(errors).toEqual({ weather: '请选择天气' });
    expect(errors.mood).toBeUndefined();
    expect(errors.caption).toBeUndefined();
  });

  it('只缺心情时只报心情', () => {
    const errors = validateCardForm({ weather: '晴', mood: '', caption: '今天真好' });
    expect(errors).toEqual({ mood: '请选择心情' });
    expect(errors.weather).toBeUndefined();
    expect(errors.caption).toBeUndefined();
  });

  it('只缺一句话时只报一句话', () => {
    const errors = validateCardForm({ weather: '晴', mood: '开心', caption: '' });
    expect(errors).toEqual({ caption: '请填写一句话' });
    expect(errors.weather).toBeUndefined();
    expect(errors.mood).toBeUndefined();
  });

  it('三个都缺时一次报出三条', () => {
    expect(validateCardForm({ weather: '', mood: '', caption: '' })).toEqual({
      weather: '请选择天气',
      mood: '请选择心情',
      caption: '请填写一句话',
    });
  });

  it('字段缺失（undefined）与空串同样算没填', () => {
    // 编辑页回填的老数据可能整条字段都没有，不该被当成「已填」放过去
    expect(validateCardForm({})).toEqual({
      weather: '请选择天气',
      mood: '请选择心情',
      caption: '请填写一句话',
    });
  });

  it('null 同样算没填', () => {
    expect(validateCardForm({ weather: null, mood: null, caption: null })).toEqual({
      weather: '请选择天气',
      mood: '请选择心情',
      caption: '请填写一句话',
    });
  });

  it('全是空格的一句话算没填（否则会存下一句空白）', () => {
    const errors = validateCardForm({ weather: '晴', mood: '开心', caption: '   \n  ' });
    expect(errors.caption).toBe('请填写一句话');
  });

  it('天气、心情只含空格也算没填', () => {
    const errors = validateCardForm({ weather: ' ', mood: '  ', caption: '今天真好' });
    expect(errors.weather).toBe('请选择天气');
    expect(errors.mood).toBe('请选择心情');
  });

  it('一句话前后有空白但内容非空时通过校验', () => {
    expect(validateCardForm({ weather: '晴', mood: '开心', caption: '  今天真好  ' })).toEqual({});
  });

  it('提示文案与改动前 Alert 的原话一致', () => {
    // 原来的弹窗是 Alert.alert('请选择天气') 等，这里换成内联红字但不能改措辞
    expect(VALIDATION_MESSAGES.weather).toBe('请选择天气');
    expect(VALIDATION_MESSAGES.mood).toBe('请选择心情');
    expect(VALIDATION_MESSAGES.caption).toBe('请填写一句话');
    expect(validateCardForm({}).weather).toBe(VALIDATION_MESSAGES.weather);
  });
});

describe('deleteCardConfirmText', () => {
  it('带照片时提到照片会被一并删除', () => {
    const text = deleteCardConfirmText(true);
    expect(text).toContain('照片');
    expect(text).toContain('一并删除');
  });

  it('带照片时提到删除后无法恢复', () => {
    expect(deleteCardConfirmText(true)).toContain('无法恢复');
  });

  it('不写死照片张数（照片可能被别的卡片共用）', () => {
    // 写「1 张照片」会在去重导致实际删不掉文件时说错话
    const text = deleteCardConfirmText(true);
    expect(text).not.toMatch(/\d+\s*张/);
    expect(text).toContain('不再被其他卡片使用的照片');
  });

  it('卡片没有照片时退化成更短的文案，仍带「无法恢复」', () => {
    const text = deleteCardConfirmText(false);
    expect(text).toBe('删除后无法恢复。');
    expect(text).toContain('无法恢复');
  });

  it('默认按有照片处理', () => {
    expect(deleteCardConfirmText()).toBe(deleteCardConfirmText(true));
  });
});

describe('formatBytes', () => {
  it('小于 1KB 显示整数字节', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('1KB 起显示一位小数', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });

  it('1MB 起显示一位小数', () => {
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
  });

  it('四舍五入到 1024 KB 时升档成 MB，不显示成 1024.0 KB', () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe('1.0 MB');
  });

  it('非法输入回落到 0 B', () => {
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(NaN)).toBe('0 B');
    expect(formatBytes(Infinity)).toBe('0 B');
    expect(formatBytes(-Infinity)).toBe('0 B');
  });

  it('结果一定带单位，调用方不需要自己拼', () => {
    expect(formatBytes(1024)).toMatch(/^\d+(\.\d)? (B|KB|MB)$/);
  });
});

describe('TOAST_DURATION_MS', () => {
  it('停留 2 秒', () => {
    expect(TOAST_DURATION_MS).toBe(2000);
  });
});
