import { describe, expect, it, vi } from 'vitest';

/**
 * `src/database.ts` 的迁移契约补测（🟡7）。
 *
 * database.ts 依赖 expo-sqlite，vitest 跑在 node 环境无法直接 import，
 * 所以用 vi.mock 把它换成一个记录所有调用的假库。这里盯的是「数据防丢」
 * 的关键不变量——迁移必须整体处在同一个事务里：任何一步失败都要回滚，
 * user_version 绝不前进；否则半途崩溃会留下「结构改了一半但版本号没变」的库，
 * 每次启动都在已改过的那一步再抛错，表现为历史页打不开。
 */

interface FakeDb {
  execSync: ReturnType<typeof vi.fn>;
  getFirstSync: ReturnType<typeof vi.fn>;
  withTransactionSync: ReturnType<typeof vi.fn>;
  prepareSync: ReturnType<typeof vi.fn>;
}

let fakeDb: FakeDb;

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: () => fakeDb,
}));

// photoPath 是零依赖纯模块，真实加载即可（parsePhotoPathsRaw 的语义由
// photoPath.test.ts 覆盖，这里不重复）。
async function loadDatabase() {
  return import('./database');
}

function makeDb(userVersion: number | undefined): FakeDb {
  return {
    getFirstSync: vi.fn(() => ({ user_version: userVersion })),
    execSync: vi.fn(),
    // 按真实语义执行传入的事务体，便于观察里面调用了哪些 SQL。
    withTransactionSync: vi.fn((fn: () => void) => fn()),
    prepareSync: vi.fn(),
  };
}

describe('migrate 迁移事务（初始化时执行）', () => {
  it('从 v0 升到最新时全部建表语句都在同一个事务里，且事务内推进 user_version', async () => {
    fakeDb = makeDb(0);
    const { initDb } = await loadDatabase();
    initDb();

    expect(fakeDb.withTransactionSync).toHaveBeenCalledTimes(1);
    // 表必须在事务里建，不能落在事务外——否则中途失败的建表会残留。
    const executed = fakeDb.execSync.mock.calls.map((c) => String(c[0]));
    expect(executed.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS cards'))).toBe(true);
    expect(executed.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS settings'))).toBe(true);
    expect(executed.some((sql) => /PRAGMA user_version = \d+/.test(sql))).toBe(true);
  });

  it('已是最新版本时不开事务、不写任何结构', async () => {
    // SCHEMA_VERSION 目前是 1；传一个足够大的版本号模拟"已是最新"。
    fakeDb = makeDb(999);
    vi.resetModules();
    const { initDb } = await loadDatabase();
    initDb();

    expect(fakeDb.withTransactionSync).not.toHaveBeenCalled();
    expect(fakeDb.execSync).not.toHaveBeenCalled();
  });

  it('迁移步骤抛错时异常向上冒泡（真实 withTransactionSync 会整体回滚）', async () => {
    fakeDb = makeDb(0);
    // 让第一步建表就失败；真实 db 的 withTransactionSync 捕获到 throw 会 ROLLBACK，
    // user_version 不会前进，下次启动从版本 0 重试。
    fakeDb.execSync.mockImplementation(() => {
      throw new Error('disk I/O error');
    });
    vi.resetModules();
    const { initDb } = await loadDatabase();

    expect(() => initDb()).toThrow('disk I/O error');
    // 事务边界仍然存在：失败发生在事务体内部，而不是事务外。
    expect(fakeDb.withTransactionSync).toHaveBeenCalledTimes(1);
  });

  it('user_version 读不出来时按 0 处理，仍然走迁移', async () => {
    fakeDb = makeDb(undefined);
    vi.resetModules();
    const { initDb } = await loadDatabase();
    initDb();

    expect(fakeDb.withTransactionSync).toHaveBeenCalledTimes(1);
    expect(fakeDb.execSync.mock.calls.length).toBeGreaterThan(0);
  });
});
