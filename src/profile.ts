import type { Db } from "./db.ts";
import { ExtractionError, parseExtraction, type Extraction, type Extractor, type Operation } from "./extraction.ts";
import { withTimeout, type RunInOrder } from "./queue.ts";
import { canonicalSkill } from "./skills.ts";

const RECENT_CHANGES = 20;

type Category = Operation["category"];
type NoteStatus = "pending" | "processed" | "failed";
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

type Dependencies = { db: Db; extract: Extractor; inOrder: RunInOrder; timeoutMs: number };

export async function addNote(deps: Dependencies, studentId: string, text: string) {
  // Save the note before anything can fail. It is the one thing we cannot recreate.
  const { noteId, isNew } = saveNote(deps.db, studentId, text);

  // Each student's notes are processed in arrival order. Otherwise a slow "I joined chess club"
  // could finish after "I quit chess club" and win.
  const result = await deps.inOrder(studentId, () => processNote(deps, studentId, noteId, text));
  return { ...result, isNew };
}

async function processNote({ db, extract, timeoutMs }: Dependencies, studentId: string, noteId: number, text: string) {
  const { status } = db.prepare("SELECT status FROM notes WHERE id = ?").get(noteId) as { status: NoteStatus };
  if (status === "processed") {
    return { note: { id: noteId, status }, changes: [], warnings: ["This is the same as the student's latest note, so nothing changed."], extractionMs: 0 };
  }

  // Extract outside any transaction, so a slow AI call never holds the database lock.
  const started = performance.now();
  let extraction: ReturnType<typeof parseExtraction>;
  try {
    const raw = await withTimeout(extract(text), timeoutMs, () => new ExtractionError("The extractor took too long"));
    extraction = parseExtraction(raw, text);
  } catch (error) {
    db.prepare("UPDATE notes SET status = 'failed' WHERE id = ?").run(noteId);
    const message = error instanceof ExtractionError ? error.message : "The extractor could not be reached";
    throw new NoteNotProcessedError(noteId, message);
  }
  const extractionMs = Math.round(performance.now() - started);

  // Profile, log and note status change together or not at all.
  const { changes, warnings } = db.transaction(() => {
    const result = applyExtraction(db, studentId, noteId, extraction);
    if (extraction.rejected.length > 0) {
      result.warnings.push(`Left out because the extractor's quote is not in the note: ${extraction.rejected.join(", ")}.`);
    }
    db.prepare("UPDATE notes SET status = 'processed' WHERE id = ?").run(noteId);
    return result;
  }).immediate();

  return { note: { id: noteId, status: "processed" as const }, changes, warnings, extractionMs };
}

function saveNote(db: Db, studentId: string, text: string): { noteId: number; isNew: boolean } {
  return db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO students (id, created_at) VALUES (?, ?)").run(studentId, now());

    // Only the latest note is compared. Blocking all repeats would stop a student
    // from returning to an earlier goal in the same words.
    const latest = db.prepare("SELECT id, text FROM notes WHERE student_id = ? ORDER BY id DESC LIMIT 1").get(studentId) as { id: number; text: string } | undefined;
    if (latest?.text === text) return { noteId: latest.id, isNew: false };

    const { lastInsertRowid } = db
      .prepare("INSERT INTO notes (student_id, text, status, created_at) VALUES (?, ?, 'pending', ?)")
      .run(studentId, text, now());
    return { noteId: Number(lastInsertRowid), isNew: true };
  }).immediate();
}

function applyExtraction(db: Db, studentId: string, noteId: number, extraction: Extraction) {
  const changes: Change[] = [];
  const warnings: string[] = [];
  const goalsBefore = db
    .prepare("SELECT id, category, name, status FROM profile_items WHERE student_id = ? AND category = 'goal' AND status = 'active'")
    .all(studentId) as Item[];

  // Say so when nothing was understood. Silence would look like success.
  if (extraction.operations.length === 0) {
    warnings.push("The note was saved, but nothing in it was recognized, so the profile was not changed.");
  }

  for (const op of extraction.operations) {
    const matches = op.action === "end" ? findLongerNames(db, studentId, op) : [];
    if (matches.length > 1) {
      warnings.push(`"${op.name}" could mean ${matches.join(" or ")}. All were kept because the note does not say which one ended.`);
      continue;
    }
    if (matches[0]) op.name = matches[0];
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

// "I quit chess" can be about the stored "chess club". Without this, the club would stay current
// while "chess" appears in the past. Skills are left out: "React" is not "React Native".
function findLongerNames(db: Db, studentId: string, op: Operation): string[] {
  if (op.category === "skill") return [];
  const key = normalize(op.name);
  const stored = db
    .prepare("SELECT name, normalized_key AS key, status FROM profile_items WHERE student_id = ? AND category = ?")
    .all(studentId, op.category) as { name: string; key: string; status: Item["status"] }[];
  if (!key || stored.some((item) => item.key === key)) return [];

  const words = key.split(" ");
  return stored.filter((item) => item.status === "active" && words.every((word) => item.key.split(" ").includes(word))).map((item) => item.name);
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

  // With MAX(), SQLite takes note_id from the same row, so this is the note behind the latest change.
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

  // A failed note must be visible, or the student would think it had been counted.
  const unprocessedNotes = db
    .prepare(`
      SELECT n.id AS noteId, n.text, n.status, n.created_at AS receivedAt FROM notes n
      WHERE n.student_id = ? AND n.status != 'processed'
        AND NOT EXISTS (SELECT 1 FROM notes later WHERE later.student_id = n.student_id AND later.id > n.id AND later.text = n.text AND later.status = 'processed')
      ORDER BY n.id`)
    .all(studentId);

  return { studentId, current: group("active"), past: group("ended"), recentChanges, unprocessedNotes };
}
