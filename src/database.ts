import { openDatabaseSync } from 'expo-sqlite';
import type { Card, TemplateName } from './types';

const DB_NAME = 'shadow-cast.db';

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

export function initDb(): void {
  getDatabase();
}

function getDatabase(): Database {
  if (database) return database;
  database = openDatabaseSync(DB_NAME);
  database.execSync(CREATE_CARDS_TABLE);
  return database;
}

function parsePhotoPaths(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((path: unknown): path is string => typeof path === 'string');
    }
  } catch {
    return [];
  }
  return [];
}

function rowToCard(row: CardRow): Card {
  return {
    id: row.id,
    date: row.date,
    weather: row.weather,
    mood: row.mood,
    location: row.location,
    caption: row.caption,
    template: row.template as TemplateName,
    photoPaths: parsePhotoPaths(row.photoPaths),
    createdAt: row.createdAt,
  };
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

export function getCard(id: string): Card | null {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT * FROM cards WHERE id = ?');
  try {
    const result = stmt.executeSync<CardRow>([id]);
    const row = result.getFirstSync();
    if (!row) return null;
    return rowToCard(row);
  } finally {
    stmt.finalizeSync();
  }
}

export function listCards(): Card[] {
  const db = getDatabase();
  const stmt = db.prepareSync('SELECT * FROM cards ORDER BY date DESC, createdAt DESC');
  try {
    const result = stmt.executeSync<CardRow>();
    return result.getAllSync().map(rowToCard);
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
      deleted = rowToCard(row);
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
      cards = result.getAllSync().map(rowToCard);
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
