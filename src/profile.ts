import type { Db } from "./db.ts";
import { ExtractionError, parseExtraction, type Extraction, type Extractor, type Operation } from "./extraction.ts";
import { canonicalSkill } from "./skills.ts";

const RECENT_CHANGES = 20;

type Category = Operation["category"];
type Note = { id: number; text: string; status: "pending" | "processed" | "failed" };
type Item = { id: number; category: Category; name: string; status: "active" | "ended" };
type Change = { action: "added" | "ended" | "reactivated"; category: Category; name: string; reason: string; quote: string; noteId: number };

export class NoteNotProcessedError extends Error {
  readonly noteId: number;
  constructor(noteId: number, message: string) {
    super(message);
    this.noteId = noteId;
  }
}

const now = () => new Date().toISOString();
const normalize = (name: string) =>
  name.normalize("NFKC").toLowerCase().replace(/^(?:an?|the|my|our)\s+/, "").replace(/\s+/g, " ").trim();

export async function addNote(db: Db, extract: Extractor, studentId: string, text: string) {
  // 1. Save the note before anything can fail. It is the one thing we cannot recreate.
  const { note, isNew } = saveNote(db, studentId, text);
  if (note.status === "processed") {
    return { note: { id: note.id, status: note.status }, isNew, changes: [], warnings: ["This is the same as the student's latest note, so nothing changed."], extractionMs: 0 };
  }

  // 2. Extract outside any transaction, so a slow AI call never holds the database lock.
  const started = performance.now();
  let extraction: Extraction;
  try {
    extraction = parseExtraction(await extract(text), text);
  } catch (error) {
    db.prepare("UPDATE notes SET status = 'failed' WHERE id = ? AND status = 'pending'").run(note.id);
    const message = error instanceof ExtractionError ? error.message : "The extractor could not be reached";
    throw new NoteNotProcessedError(note.id, message);
  }
  const extractionMs = Math.round(performance.now() - started);

  // 3. Profile, log and note status change together or not at all.
  const { changes, warnings } = db.transaction(() => {
    const result = applyExtraction(db, studentId, note.id, extraction);
    db.prepare("UPDATE notes SET status = 'processed' WHERE id = ?").run(note.id);
    return result;
  }).immediate();

  return { note: { id: note.id, status: "processed" as const }, isNew, changes, warnings, extractionMs };
}

function saveNote(db: Db, studentId: string, text: string): { note: Note; isNew: boolean } {
  return db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO students (id, created_at) VALUES (?, ?)").run(studentId, now());

    // Only the latest note is compared. Blocking all repeats would stop a student
    // from returning to an earlier goal in the same words.
    const latest = db.prepare("SELECT id, text, status FROM notes WHERE student_id = ? ORDER BY id DESC LIMIT 1").get(studentId) as Note | undefined;
    if (latest?.text === text) {
      if (latest.status === "failed") db.prepare("UPDATE notes SET status = 'pending' WHERE id = ?").run(latest.id);
      return { note: latest, isNew: false };
    }

    const { lastInsertRowid } = db
      .prepare("INSERT INTO notes (student_id, text, status, created_at) VALUES (?, ?, 'pending', ?)")
      .run(studentId, text, now());
    return { note: { id: Number(lastInsertRowid), text, status: "pending" as const }, isNew: true };
  }).immediate();
}

function applyExtraction(db: Db, studentId: string, noteId: number, extraction: Extraction) {
  const changes: Change[] = [];
  const warnings: string[] = [];
  const goalsBefore = db
    .prepare("SELECT id, category, name, status FROM profile_items WHERE student_id = ? AND category = 'goal' AND status = 'active'")
    .all(studentId) as Item[];

  for (const op of extraction.operations) {
    const change = applyOperation(db, studentId, noteId, op);
    if (change) changes.push(change);
  }

  // "I changed my mind": replace the old goal only when there is no doubt which one is meant.
  const newGoal = extraction.operations.find((op) => op.category === "goal" && op.action === "add");
  const endedAGoal = extraction.operations.some((op) => op.category === "goal" && op.action === "end");
  if (extraction.goalChanged && newGoal && !endedAGoal) {
    const others = goalsBefore.filter((goal) => normalize(goal.name) !== normalize(newGoal.name));
    if (others.length === 1) {
      const change = applyOperation(db, studentId, noteId, {
        action: "end", category: "goal", name: others[0]!.name, quote: newGoal.quote, reason: `Replaced by "${newGoal.name}"`,
      });
      if (change) changes.push(change);
    } else if (others.length > 1) {
      warnings.push(`The student changed their mind but has several goals (${others.map((g) => g.name).join(", ")}). All were kept because the note does not say which one ended.`);
    }
  }
  return { changes, warnings };
}

function applyOperation(db: Db, studentId: string, noteId: number, op: Operation): Change | null {
  const name = op.category === "skill" ? canonicalSkill(op.name) : op.name;
  const key = normalize(name);
  if (!key) return null;

  const existing = db
    .prepare("SELECT id, category, name, status FROM profile_items WHERE student_id = ? AND category = ? AND normalized_key = ?")
    .get(studentId, op.category, key) as Item | undefined;
  const status = op.action === "add" ? "active" : "ended";
  if (existing?.status === status) return null;

  let itemId: number;
  if (existing) {
    db.prepare("UPDATE profile_items SET status = ? WHERE id = ?").run(status, existing.id);
    itemId = existing.id;
  } else {
    // An unknown item can still be ended: "I dropped biology club" tells us it was once true.
    const result = db
      .prepare("INSERT INTO profile_items (student_id, category, name, normalized_key, status) VALUES (?, ?, ?, ?, ?)")
      .run(studentId, op.category, name, key, status);
    itemId = Number(result.lastInsertRowid);
  }

  const action = status === "ended" ? "ended" : existing ? "reactivated" : "added";
  db.prepare("INSERT INTO profile_changes (student_id, item_id, note_id, action, reason, quote, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(studentId, itemId, noteId, action, op.reason, op.quote, now());
  return { action, category: op.category, name: existing?.name ?? name, reason: op.reason, quote: op.quote, noteId };
}

export function getProfile(db: Db, studentId: string) {
  if (!db.prepare("SELECT 1 FROM students WHERE id = ?").get(studentId)) return null;

  const items = db
    .prepare(`
      SELECT i.category, i.name, i.status, MAX(c.id) AS last_change, c.note_id AS lastChangedByNote
      FROM profile_items i JOIN profile_changes c ON c.item_id = i.id
      WHERE i.student_id = ? GROUP BY i.id ORDER BY i.id`)
    .all(studentId) as { category: Category; name: string; status: Item["status"]; lastChangedByNote: number }[];

  const group = (status: Item["status"]) => {
    const pick = (category: Category) =>
      items.filter((i) => i.status === status && i.category === category).map(({ name, lastChangedByNote }) => ({ name, lastChangedByNote }));
    return { skills: pick("skill"), interests: pick("interest"), experiences: pick("experience"), goals: pick("goal") };
  };

  const recentChanges = db
    .prepare(`
      SELECT c.action, i.category, i.name, c.reason, c.quote, c.note_id AS noteId, c.created_at AS changedAt
      FROM profile_changes c JOIN profile_items i ON i.id = c.item_id
      WHERE c.student_id = ? ORDER BY c.id DESC LIMIT ?`)
    .all(studentId, RECENT_CHANGES);

  return { studentId, current: group("active"), past: group("ended"), recentChanges };
}
