import Database from "better-sqlite3";

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id         TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );

    -- Every accepted note, in the student's own words.
    CREATE TABLE IF NOT EXISTS notes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL REFERENCES students(id),
      text       TEXT NOT NULL,
      status     TEXT NOT NULL CHECK (status IN ('pending', 'processed', 'failed')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notes_by_student ON notes (student_id, id);

    -- The current profile. Items are ended, never deleted.
    CREATE TABLE IF NOT EXISTS profile_items (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id     TEXT NOT NULL REFERENCES students(id),
      category       TEXT NOT NULL CHECK (category IN ('skill', 'interest', 'experience', 'goal')),
      name           TEXT NOT NULL,
      normalized_key TEXT NOT NULL,
      status         TEXT NOT NULL CHECK (status IN ('active', 'ended')),
      UNIQUE (student_id, category, normalized_key)
    );

    -- What changed, and which note caused it. Rows are only ever inserted.
    CREATE TABLE IF NOT EXISTS profile_changes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL REFERENCES students(id),
      item_id    INTEGER NOT NULL REFERENCES profile_items(id),
      note_id    INTEGER NOT NULL REFERENCES notes(id),
      action     TEXT NOT NULL CHECK (action IN ('added', 'ended', 'reactivated')),
      reason     TEXT NOT NULL,
      quote      TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS changes_by_student ON profile_changes (student_id, id);
  `);
  return db;
}
