import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Ensure the data directory exists
const dataDir = path.resolve('src');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Create or open the SQLite database file in the project root
const dbPath = path.resolve('src', 'database.sqlite');
const db = new Database(dbPath);

// Initialise tables if they don't exist
function initSchema() {
  // Master config (key/value store)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS master_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `).run();

  // Users (key/value store)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS users (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `).run();

  // Families (key/value store)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS families (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `).run();

  // Transactions (structured table)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      family_email TEXT,
      date TEXT,
      description TEXT,
      amount REAL,
      type TEXT,
      category TEXT,
      deleted INTEGER DEFAULT 0
    );
  `).run();
}

initSchema();

/** Utility helpers */
function jsonStringify(obj) {
  return JSON.stringify(obj);
}
function jsonParse(str) {
  try {
    return JSON.parse(str);
  } catch (e) {
    console.error('Failed to parse JSON from SQLite:', e);
    return null;
  }
}

/** Exported API */
export const sqlite = {
  // Generic key/value operations (used for master_config, users, families)
  get: (table, key) => {
    const row = db.prepare(`SELECT value FROM ${table} WHERE key = ?`).get(key);
    return row ? jsonParse(row.value) : null;
  },
  upsert: (table, key, valueObj) => {
    const value = jsonStringify(valueObj);
    db.prepare(`INSERT INTO ${table} (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
  },
  deleteKey: (table, key) => {
    db.prepare(`DELETE FROM ${table} WHERE key = ?`).run(key);
  },
  // Transactions specific helpers
  getTransactions: (familyEmail) => {
    const stmt = db.prepare(`
      SELECT * FROM transactions
      WHERE deleted = 0 AND (family_email = ? OR family_email IS NULL)
      ORDER BY date DESC
    `);
    return stmt.all(familyEmail).map(row => ({
      id: row.id,
      family_email: row.family_email,
      date: row.date,
      description: row.description,
      amount: row.amount,
      type: row.type,
      category: row.category,
      deleted: !!row.deleted
    }));
  },
  addTransaction: (tx) => {
    db.prepare(`
      INSERT INTO transactions (id, family_email, date, description, amount, type, category, deleted)
      VALUES (@id, @family_email, @date, @description, @amount, @type, @category, 0)
    `).run({
      id: tx.id,
      family_email: tx.family_email,
      date: tx.date,
      description: tx.description,
      amount: tx.amount,
      type: tx.type,
      category: tx.category
    });
  },
  addTransactionBatch: (txArray) => {
    const insert = db.prepare(`
      INSERT INTO transactions (id, family_email, date, description, amount, type, category, deleted)
      VALUES (@id, @family_email, @date, @description, @amount, @type, @category, 0)
    `);
    const insertMany = db.transaction((items) => {
      for (const tx of items) {
        insert.run({
          id: tx.id,
          family_email: tx.family_email,
          date: tx.date,
          description: tx.description,
          amount: tx.amount,
          type: tx.type,
          category: tx.category
        });
      }
    });
    insertMany(txArray);
  },
  deleteTransaction: (id) => {
    db.prepare(`UPDATE transactions SET deleted = 1 WHERE id = ?`).run(id);
  }
};
