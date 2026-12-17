import { openDatabaseSync } from 'expo-sqlite';
import type { Card, TemplateName } from './types';
// photoPaths 的解析规则抽到零依赖的 lib 里：它是本次改动的核心安全逻辑
// （「未知」与「空」必须分得开），而 vitest 跑在 node 环境，
// `database.ts` 依赖 expo-sqlite 根本加载不了，不抽出来就没法测。
import { parsePhotoPathsRaw } from './lib/photoPath';

const DB_NAME = 'shadow-cast.db';

/**
 * 库结构版本，存在 SQLite 自己的 `PRAGMA user_version` 里（不用额外的表：
 * 那是 SQLite 给应用留的整数槽位，不占表名、不需要建表语句）。
 *
 * **加列 / 改列 / 建表都必须同时把这里 +1，并在 `MIGRATIONS` 末尾追加一步。**
 * 只在 `CREATE TABLE IF NOT EXISTS` 里改结构是不够的：老用户库里那张表已经
 * 存在，`IF NOT EXISTS` 直接跳过，新列永远不会出现，查询会报 `no such column`，
 * 表现成历史页打不开。用户看到「数据没了」往往就是从这里开始的。
 */
const SCHEMA_VERSION = 1;

const CREATE_CARDS_TABLE = `
  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    weather TEXT NOT NULL,
    mood TEXT NOT NULL,
    location TEXT NOT NULL,
    caption TEXT NOT NULL,
    template TEXT NOT NULL,
    photoPaths TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  )
`;

/**
 * 设置表：键值对，目前只存「所在城市」（日光弧线要用经纬度）。
 *
 * 新建表而不是给 cards 加列：设置是全局的、和单张卡片无关，塞进 cards
 * 会让每张卡片都冗余存一遍城市。`IF NOT EXISTS` 让这一步天然幂等——
 * 老库第一次跑到这里就建表，新库也一样。它仍然挂在 `MIGRATIONS[0]` 里，
 * 由 `SCHEMA_VERSION` 统一记版本，将来加表 / 加列都往后追加一步。
 */
const CREATE_SETTINGS_TABLE = `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )
`;

type Database = ReturnType<typeof openDatabaseSync>;

interface CardRow {
  id: string;
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: string;
  photoPaths: string;
  createdAt: number;
}

let database: Database | null = null;

/**
 * 迁移步骤表：`MIGRATIONS[i]` 把库从版本 i 升到 i+1。
 *
 * **只许往后追加，永远不改已有项**——已经发布出去的版本会在用户手机上跑过
 * 前面这些步骤，回头改历史步骤会让新老库走到不同结构上。
 * 数组长度必须等于 `SCHEMA_VERSION`，`getDatabase()` 里会断言。
 */
const MIGRATIONS: ReadonlyArray<(db: Database) => void> = [
  // v0 → v1：建 cards / settings 两张表。
  // 老库的 user_version 是 0（从来没写过），但表已经存在，`IF NOT EXISTS` 会跳过，
  // 所以这一步对老用户是空转，只会把 user_version 推到 1。
  (db) => {
    db.execSync(CREATE_CARDS_TABLE);
    db.execSync(CREATE_SETTINGS_TABLE);
  },
];

/**
 * 把库升级到 `SCHEMA_VERSION`，已经是最新则直接返回。
 *
 * 整个升级过程包在一个事务里：任何一步抛错都整体回滚，`user_version` 不会前进，
 * 下次启动会从同一个版本重试。反过来若不做事务，半途崩溃会留下
 * 「结构改了一半但版本号没变」的库，之后每次启动都会在已改过的那一步再抛错。
 */
function migrate(db: Database): void {
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  if (from >= SCHEMA_VERSION) {
    return;
  }
  db.withTransactionSync(() => {
    for (let version = from; version < SCHEMA_VERSION; version++) {
      MIGRATIONS[version](db);
    }
    // PRAGMA 不接受绑定参数，只能拼字符串；这里的值来自本文件常量，不是外部输入。
    db.execSync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

export function initDb(): void {
  getDatabase();
}

function getDatabase(): Database {
  if (database) return database;
  if (MIGRATIONS.length !== SCHEMA_VERSION) {
    // 开发期错误（加了版本号忘了写步骤，或反过来），宁可当场炸掉也别带着
    // 半套结构上线——那种库到用户手机上就是「历史页打不开」。
    throw new Error(
      `SCHEMA_VERSION (${SCHEMA_VERSION}) 与 MIGRATIONS 长度 (${MIGRATIONS.length}) 不一致`
    );
  }
  database = openDatabaseSync(DB_NAME);
  // 建表 / 升级都在这里做，而不是等第一次用到才做：
  // `saveCard` 之外的读路径（比如设置页读城市、卡片读日出日落）可能在
  // 一次写操作都没发生过的全新安装上先跑，那时表还不存在就会直接抛错。
  migrate(database);
  return database;
}

/**
 * 一行原始数据 + 它的 photoPaths 解析结果。
 *
 * `unknownPhotoPaths` 是**安全位**，不是「顺便返回的诊断信息」：
 * 上层（清扫、体检）必须凭它决定「这个卡片的文件一律不许当孤儿处理」。
 * 一旦这里退化成「解析失败 = 空数组」，用户就会莫名其妙丢照片。
 */
interface ParsedCardRow {
  card: Card;
  unknownPhotoPaths: boolean;
}

/**
 * 把一行原始记录转成卡片。
 *
 * `Card.photoPaths` 的类型是 `string[]`（`src/types.ts` 不在本次写域内，
 * 而且改动会波及所有渲染点），所以**未知**在卡片本身上只能表现为 `[]`。
 * 为了不丢掉「未知」这个信息，转换函数额外返回一个并列的布尔位
 * （见 `ParsedCardRow`），由调用方一路带到清扫与体检。
 *
 * 换句话说：`Card.photoPaths === []` 现在有两种含义——
 * 「确实没有照片」和「解析失败、不知道」。区分它们靠的是并列的
 * `unknownPhotoPaths`，不是靠 `photoPaths` 本身。
 */
function rowToCard(row: CardRow): ParsedCardRow {
  const parsed = parsePhotoPathsRaw(row.photoPaths);
  const unknown = parsed === null;
  return {
    card: {
      id: row.id,
      date: row.date,
      weather: row.weather,
      mood: row.mood,
      location: row.location,
      caption: row.caption,
      template: row.template as TemplateName,
      // 未知时给空数组：类型要求如此。**不要**把它当成「没有照片」——
      // 同一条记录的 `unknownPhotoPaths` 为 true 时，这个空数组是「不知道」。
      photoPaths: parsed ?? [],
      createdAt: row.createdAt,
    },
    unknownPhotoPaths: unknown,
  };
}

/**
 * 列出全部卡片，并附带「哪些卡片的 photoPaths 是未知」的名单。
 *
 * 为什么需要这个内部通道：`Card.photoPaths` 只能是 `string[]`，
 * 「解析失败」这个事实没法塞进卡片本身；而清扫逻辑**必须**知道它，
 * 否则就会把一张卡片正在用的照片当成孤儿删掉。
 *
 * 为什么不改 `Card` 类型：`src/types.ts` 是别的 agent 的写域，
 * 而且加一个可选字段会让所有 `Card` 字面量与渲染点都要跟着改，
 * 收益（把一个布尔位换成两处字段）远小于风险。
 */
export function listCardsWithParseIssues(): {
  cards: Card[];
  unknownPhotoPathCardIds: string[];
} {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT * FROM cards ORDER BY date DESC, createdAt DESC');
  try {
    const result = stmt.executeSync<CardRow>();
    const cards: Card[] = [];
    const unknownPhotoPathCardIds: string[] = [];
    for (const row of result.getAllSync()) {
      const parsed = rowToCard(row);
      cards.push(parsed.card);
      if (parsed.unknownPhotoPaths) {
        unknownPhotoPathCardIds.push(parsed.card.id);
      }
    }
    return { cards, unknownPhotoPathCardIds };
  } finally {
    stmt.finalizeSync();
  }
}

export function saveCard(card: Card): void {
  const db = getDatabase();
  const stmt = db.prepareSync(
    'INSERT OR REPLACE INTO cards (id, date, weather, mood, location, caption, template, photoPaths, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  try {
    stmt.executeSync([
      card.id,
      card.date,
      card.weather,
      card.mood,
      card.location,
      card.caption,
      card.template,
      JSON.stringify(card.photoPaths),
      card.createdAt,
    ]);
  } finally {
    stmt.finalizeSync();
  }
}

/**
 * 批量写卡片，全部放进一次 `withTransactionSync`。
 *
 * 备份恢复必须原子：逐行 `saveCard()` 各自自动提交，进程被强杀会留下半套恢复，
 * 而备份文件格式承诺的是「要么全有、要么全无」。一次事务保证中途失败时
 * 已经写入的行全部回滚，调用方可以放心地整体重试。
 *
 * 空数组直接返回：不该为一趟空恢复开事务（也会让测试里的假库少一次无谓调用）。
 */
export function saveCards(cards: Card[]): void {
  if (cards.length === 0) {
    return;
  }
  const db = getDatabase();
  const stmt = db.prepareSync(
    'INSERT OR REPLACE INTO cards (id, date, weather, mood, location, caption, template, photoPaths, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  try {
    db.withTransactionSync(() => {
      for (const card of cards) {
        stmt.executeSync([
          card.id,
          card.date,
          card.weather,
          card.mood,
          card.location,
          card.caption,
          card.template,
          JSON.stringify(card.photoPaths),
          card.createdAt,
        ]);
      }
    });
  } finally {
    stmt.finalizeSync();
  }
}

export function getCard(id: string): Card | null {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT * FROM cards WHERE id = ?');
  try {
    const result = stmt.executeSync<CardRow>([id]);
    const row = result.getFirstSync();
    if (!row) return null;
    return rowToCard(row).card;
  } finally {
    stmt.finalizeSync();
  }
}

export function listCards(): Card[] {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT * FROM cards ORDER BY date DESC, createdAt DESC');
  try {
    const result = stmt.executeSync<CardRow>();
    return result.getAllSync().map((row) => rowToCard(row).card);
  } finally {
    stmt.finalizeSync();
  }
}

export function deleteCard(id: string): Card | null {
  const db = getDatabase();
  let deleted: Card | null = null;
  // 读和删必须在同一个事务里：分开两条语句时中途崩溃会留下
  // 「记录还在但照片文件已被删」或者反过来的不一致状态。
  db.withTransactionSync(() => {
    const selectStmt = db.prepareSync('SELECT * FROM cards WHERE id = ?');
    try {
      const result = selectStmt.executeSync<CardRow>([id]);
      const row = result.getFirstSync();
      if (!row) return;
      const deleteStmt = db.prepareSync('DELETE FROM cards WHERE id = ?');
      try {
        deleteStmt.executeSync([id]);
      } finally {
        deleteStmt.finalizeSync();
      }
      deleted = rowToCard(row).card;
    } finally {
      selectStmt.finalizeSync();
    }
  });
  return deleted;
}

export function clearAll(): Card[] {
  const db = getDatabase();
  let cards: Card[] = [];
  // 同 deleteCard：读全量和清空必须在同一事务里，否则中途崩溃会返回
  // 一份「已经不存在」的卡片列表给调用方，让它去删根本没删掉的照片。
  db.withTransactionSync(() => {
    const selectStmt = db.prepareSync('SELECT * FROM cards ORDER BY date DESC, createdAt DESC');
    try {
      const result = selectStmt.executeSync<CardRow>();
      cards = result.getAllSync().map((row) => rowToCard(row).card);
    } finally {
      selectStmt.finalizeSync();
    }
    const deleteStmt = db.prepareSync('DELETE FROM cards');
    try {
      deleteStmt.executeSync([]);
    } finally {
      deleteStmt.finalizeSync();
    }
  });
  return cards;
}

/**
 * 读一条设置。不存在返回 null。
 *
 * 返回 null 而不是空串：调用方要靠它区分「没设置过」和「设置成了空值」——
 * 日光弧线在没有城市时必须整条不渲染，空串当城市 id 会去查表查不到，
 * 但显式的 null 让这条判断写在类型上，不依赖下游的巧合。
 */
export function getSetting(key: string): string | null {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT value FROM settings WHERE key = ?');
  try {
    const result = stmt.executeSync<{ value: string }>([key]);
    const row = result.getFirstSync();
    return row ? row.value : null;
  } finally {
    stmt.finalizeSync();
  }
}

/**
 * 写一条设置（存在则覆盖）。
 *
 * 用 `INSERT OR REPLACE` 而不是先删后插：两条语句之间崩溃会留下「设置没了」
 * 的状态，而设置页切城市是个高频动作。单条语句天然原子。
 */
export function setSetting(key: string, value: string): void {
  const db = getDatabase();
  const stmt = db.prepareSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  try {
    stmt.executeSync([key, value]);
  } finally {
    stmt.finalizeSync();
  }
}
