import { describe, expect, it } from 'vitest';

import {
  buildMonthGrid,
  formatDisplayDate,
  formatMonthLabel,
  parseDisplayDate,
  sameDay,
  toLocalDateString,
} from './date';

/**
 * `date.ts` 的用例。
 *
 * 全部用「本地构造 + 本地取值」（`new Date(2026, 11, 12)` 这种），
 * 不写 ISO 字符串、不写时间戳：这些函数按设计就是**本地时区**语义，
 * 用 UTC 常量构造会在非东八区的机器上让用例差一天。
 */

describe('toLocalDateString', () => {
  it('月和日都补零到两位', () => {
    // 1 月 5 日：两个字段都只有一位，最容易漏补
    expect(toLocalDateString(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(toLocalDateString(new Date(2026, 8, 9))).toBe('2026-09-09');
  });

  it('已是两位时不重复补零', () => {
    expect(toLocalDateString(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(toLocalDateString(new Date(2026, 9, 10))).toBe('2026-10-10');
  });

  it('只看本地年月日，忽略时分秒', () => {
    // 同一天的不同时刻必须得到同一个日期串，否则「今天」的判断会随点击时间漂移
    expect(toLocalDateString(new Date(2026, 11, 12, 0, 0, 0))).toBe('2026-12-12');
    expect(toLocalDateString(new Date(2026, 11, 12, 23, 59, 59))).toBe('2026-12-12');
  });
});

describe('sameDay', () => {
  it('同一天不同时刻为 true', () => {
    expect(sameDay(new Date(2026, 11, 12, 0, 0), new Date(2026, 11, 12, 23, 59))).toBe(true);
  });

  it('相邻两天为 false', () => {
    expect(sameDay(new Date(2026, 11, 12), new Date(2026, 11, 13))).toBe(false);
  });

  it('同年月日但不同月份 / 年份为 false', () => {
    // 只比日会漏掉这两个：12 月 12 日 vs 11 月 12 日、2026 年 vs 2025 年
    expect(sameDay(new Date(2026, 11, 12), new Date(2026, 10, 12))).toBe(false);
    expect(sameDay(new Date(2026, 11, 12), new Date(2025, 11, 12))).toBe(false);
  });
});

describe('buildMonthGrid', () => {
  it('每一行都补齐到 7 列', () => {
    // 12 月 1 日是周二、31 天 → 末行只有 4 格有值。
    // 末行不补满的话格子是 flex:1，会被拉宽成 1/4 而不是 1/7，和历史页上面几行对不齐。
    const grid = buildMonthGrid(new Date(2026, 11, 1));
    expect(grid.rows.length).toBe(5);
    for (const row of grid.rows) {
      expect(row).toHaveLength(7);
    }
    expect(grid.rows[4]).toEqual([28, 29, 30, 31, null, null, null]);
  });

  it('周一为每周第一天（12 月 1 日是周二，首行左边只空 1 格）', () => {
    const grid = buildMonthGrid(new Date(2026, 11, 1));
    expect(grid.rows[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
  });

  it('月初是周日时左边空 6 格（周日排在一周最后）', () => {
    // 2026-02-01 是周日。按「周日=0」的朴素算法会变成左边空 0 格、整月错位一天。
    const grid = buildMonthGrid(new Date(2026, 1, 1));
    expect(grid.rows[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(grid.rows[0][6]).toBe(1);
  });

  it('月初是周一时首行直接从 1 开始，不留空格', () => {
    // 2026-06-01 是周一
    const grid = buildMonthGrid(new Date(2026, 5, 1));
    expect(grid.rows[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('月末边界：闰年 2 月是 29 天，平年是 28 天', () => {
    const leap = buildMonthGrid(new Date(2024, 1, 1));
    expect(leap.rows.flat().filter((v) => v !== null)).toHaveLength(29);
    expect(leap.rows[4]).toEqual([26, 27, 28, 29, null, null, null]);

    const common = buildMonthGrid(new Date(2026, 1, 1));
    expect(common.rows.flat().filter((v) => v !== null)).toHaveLength(28);
    expect(common.rows[4]).toEqual([23, 24, 25, 26, 27, 28, null]);
  });

  it('刚好排满时不多出一行空行', () => {
    // 2021-02-01 是周一且只有 28 天 → 正好 4 行。
    // 补 null 的循环若写成 `<= 7` 之类，这里会多出一整行。
    const grid = buildMonthGrid(new Date(2021, 1, 1));
    expect(grid.rows).toHaveLength(4);
    expect(grid.rows[3]).toEqual([22, 23, 24, 25, 26, 27, 28]);
  });

  it('每个非 null 格子按 1..N 连续递增，且都在 1..31 内', () => {
    const grid = buildMonthGrid(new Date(2026, 11, 1));
    const days = grid.rows.flat().filter((v): v is number => v !== null);
    expect(days).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
  });

  it('回填 year / month，month 是 0-based', () => {
    expect(buildMonthGrid(new Date(2026, 11, 12))).toMatchObject({ year: 2026, month: 11 });
    expect(buildMonthGrid(new Date(2026, 0, 31))).toMatchObject({ year: 2026, month: 0 });
  });

  it('传月中任意一天与传月初得到同一个网格', () => {
    // 网格只依赖年月，用「今天」构造时不能因为今天是几号而变
    expect(buildMonthGrid(new Date(2026, 11, 12))).toEqual(buildMonthGrid(new Date(2026, 11, 1)));
    expect(buildMonthGrid(new Date(2026, 11, 31))).toEqual(buildMonthGrid(new Date(2026, 11, 1)));
  });
});

describe('parseDisplayDate', () => {
  it('合法日期拆成「年」「月日」两段，并带上长短两种星期', () => {
    expect(parseDisplayDate('2026-12-12')).toEqual({
      year: '2026 年',
      monthDay: '12 月 12 日',
      weekdayShort: '周六',
      weekdayLong: '星期六',
    });
  });

  it('展示文案里的月日不补零', () => {
    // 库里存 `2026-01-05`，卡片上要显示「1 月 5 日」而不是「01 月 05 日」
    expect(parseDisplayDate('2026-01-05')).toEqual({
      year: '2026 年',
      monthDay: '1 月 5 日',
      weekdayShort: '周一',
      weekdayLong: '星期一',
    });
  });

  it('挡掉不存在的日子：2026-02-30 / 2026-02-29（平年）', () => {
    // 这两个都能过正则、也能过 1..31 的范围检查，只有 Date 回写能抓住
    expect(parseDisplayDate('2026-02-30')).toBeNull();
    expect(parseDisplayDate('2026-02-29')).toBeNull();
    expect(parseDisplayDate('2026-04-31')).toBeNull();
  });

  it('闰年 2 月 29 日是合法的', () => {
    expect(parseDisplayDate('2024-02-29')).toEqual({
      year: '2024 年',
      monthDay: '2 月 29 日',
      weekdayShort: '周四',
      weekdayLong: '星期四',
    });
  });

  it('挡掉越界月份与日期', () => {
    expect(parseDisplayDate('2026-13-01')).toBeNull();
    expect(parseDisplayDate('2026-00-10')).toBeNull();
    expect(parseDisplayDate('2026-12-00')).toBeNull();
    expect(parseDisplayDate('2026-12-32')).toBeNull();
  });

  it('挡掉格式不对的输入', () => {
    expect(parseDisplayDate('')).toBeNull();
    expect(parseDisplayDate('abc')).toBeNull();
    expect(parseDisplayDate('2026-1-5')).toBeNull();
    expect(parseDisplayDate('2026/12/12')).toBeNull();
    expect(parseDisplayDate('20261212')).toBeNull();
  });

  it('容忍首尾空白', () => {
    expect(parseDisplayDate(' 2026-12-12 ')).toEqual({
      year: '2026 年',
      monthDay: '12 月 12 日',
      weekdayShort: '周六',
      weekdayLong: '星期六',
    });
  });
});

describe('星期计算', () => {
  /**
   * 期望值硬编码的依据：`parseDisplayDate` 用 `new Date(y, m - 1, d)` 构造**本地**日期，
   * 星期是本地日历的属性，同一本地日期的 `getDay()` 在任何时区都恒定——
   * 换时区只会让同一个「时刻」落到别的日期，不会改变「2026-12-12 是周六」这件事。
   * 所以这些断言在 `TZ=UTC` 下也必须全绿。
   */

  it('周日是边界：getDay() 为 0，不能被当成「无效」漏掉', () => {
    // 用 `if (!weekday)` 之类的写法判断就会把周日错判成缺失，这里专门盯住它
    expect(parseDisplayDate('2026-03-01')?.weekdayShort).toBe('周日');
    expect(parseDisplayDate('2026-03-01')?.weekdayLong).toBe('星期日');
    expect(parseDisplayDate('2026-02-01')?.weekdayShort).toBe('周日');
  });

  it('周一是另一个边界：一周的第一天（按周一开头的日历口径）', () => {
    expect(parseDisplayDate('2026-06-01')?.weekdayShort).toBe('周一');
    expect(parseDisplayDate('2026-01-05')?.weekdayShort).toBe('周一');
  });

  it('周六是最容易和周日混淆的一端（短名都以「周」开头）', () => {
    expect(parseDisplayDate('2026-12-12')?.weekdayShort).toBe('周六');
    expect(parseDisplayDate('2026-02-28')?.weekdayShort).toBe('周六');
  });

  it('跨月：2 月 28 日（周六）到 3 月 1 日（周日）连着但不越界', () => {
    expect(parseDisplayDate('2026-02-28')?.weekdayShort).toBe('周六');
    expect(parseDisplayDate('2026-03-01')?.weekdayShort).toBe('周日');
  });

  it('跨年：12 月 31 日与次年 1 月 1 日的星期各自独立', () => {
    expect(parseDisplayDate('2026-12-31')?.weekdayShort).toBe('周四');
    expect(parseDisplayDate('2026-01-01')?.weekdayShort).toBe('周四');
  });

  it('闰年 2 月 29 日之后是 3 月 1 日（平年会跳过这一天，星期跟着漂）', () => {
    expect(parseDisplayDate('2024-02-29')?.weekdayShort).toBe('周四');
    expect(parseDisplayDate('2024-03-01')?.weekdayShort).toBe('周五');
  });

  it('同一日期不同年份的星期可以不同（证明不是按「月日」查表）', () => {
    // 2025-12-12 是周五，2026-12-12 是周六。若实现偷懒按「12 月 12 日」硬编码，这里会挂。
    expect(parseDisplayDate('2025-12-12')?.weekdayShort).toBe('周五');
    expect(parseDisplayDate('2026-12-12')?.weekdayShort).toBe('周六');
  });

  it('长短两套文案首尾对得上（周日/周六 覆盖数组两端）', () => {
    expect(parseDisplayDate('2026-03-01')?.weekdayLong).toBe('星期日');
    expect(parseDisplayDate('2021-02-28')?.weekdayLong).toBe('星期日');
    expect(parseDisplayDate('2026-02-28')?.weekdayLong).toBe('星期六');
  });

  it('非法输入拿不到星期（返回 null，不返回空串对象）', () => {
    // 返回 `{ weekdayShort: '' }` 会让调用方以为解析成功，卡片上多出一个空的日期块
    expect(parseDisplayDate('2026-02-30')).toBeNull();
    expect(parseDisplayDate('2026-13-01')).toBeNull();
    expect(parseDisplayDate('')).toBeNull();
  });
});

describe('formatDisplayDate', () => {
  it("'card' 样式（默认）：月日 + 紧凑星期，不带年份", () => {
    // 卡片上「年」由 dateYear 小字单独渲染，这里不能重复带出来
    expect(formatDisplayDate('2026-12-12', 'card')).toBe('12 月 12 日 · 周六');
    expect(formatDisplayDate('2026-01-05', 'card')).toBe('1 月 5 日 · 周一');
    expect(formatDisplayDate('2026-03-01', 'card')).toBe('3 月 1 日 · 周日');
  });

  it("省略 style 时等同 'card'，CardView 现有的单参数调用不受影响", () => {
    expect(formatDisplayDate('2026-12-12')).toBe('12 月 12 日 · 周六');
  });

  it("'list' 样式：完整年月日 + 长星期", () => {
    expect(formatDisplayDate('2026-12-12', 'list')).toBe('2026 年 12 月 12 日 星期六');
    expect(formatDisplayDate('2026-01-05', 'list')).toBe('2026 年 1 月 5 日 星期一');
    expect(formatDisplayDate('2026-03-01', 'list')).toBe('2026 年 3 月 1 日 星期日');
  });

  it('两种样式的年月日部分用的是同一套带空格写法', () => {
    // 卡片大字和列表日期必须是同一个「12 月 12 日」，否则三处一致性只是表面一致
    const card = formatDisplayDate('2026-12-12', 'card');
    const list = formatDisplayDate('2026-12-12', 'list');
    expect(card.startsWith('12 月 12 日')).toBe(true);
    expect(list).toContain('12 月 12 日');
  });

  it('非法输入原样返回（去掉首尾空白），不抛异常，两种 style 都一样', () => {
    // 库里被手改坏的老数据不该让卡片或历史页白屏
    expect(formatDisplayDate('bad')).toBe('bad');
    expect(formatDisplayDate('bad', 'list')).toBe('bad');
    expect(formatDisplayDate(' 2026-02-30 ')).toBe('2026-02-30');
    expect(formatDisplayDate(' 2026-02-30 ', 'list')).toBe('2026-02-30');
    expect(formatDisplayDate('')).toBe('');
    expect(formatDisplayDate('', 'list')).toBe('');
  });
});

describe('formatMonthLabel', () => {
  it('YYYY-MM 转成中文年月', () => {
    expect(formatMonthLabel('2026-12')).toBe('2026 年 12 月');
    expect(formatMonthLabel('2026-01')).toBe('2026 年 1 月');
  });

  it('非法月份原样返回', () => {
    expect(formatMonthLabel('2026-13')).toBe('2026-13');
    expect(formatMonthLabel('2026-00')).toBe('2026-00');
    expect(formatMonthLabel('2026-1')).toBe('2026-1');
    expect(formatMonthLabel('bad')).toBe('bad');
    expect(formatMonthLabel('')).toBe('');
  });
});
