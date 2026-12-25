import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { buildApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import type { Extractor } from "../src/extraction.ts";
import { ruleBasedExtractor } from "../src/rules.ts";

const SAMPLE = "I dropped biology club, built a Discord bot in TypeScript, and now want a remote backend internship.";

function setup(extract: Extractor = ruleBasedExtractor) {
  const app = buildApp(openDb(":memory:"), extract);
  return {
    send: (payload: object) => app.inject({ method: "POST", url: "/students/maya/updates", payload }),
    profile: async () => (await app.inject("/students/maya/profile")).json(),
  };
}
const names = (items: { name: string }[]) => items.map((i) => i.name);

test("a normal note updates the profile and explains each change", async () => {
  const { send, profile } = setup();
  const response = await send({ text: SAMPLE });
  assert.equal(response.statusCode, 201);

  const { current, past, recentChanges } = await profile();
  assert.deepEqual(names(current.skills), ["TypeScript"]);
  assert.deepEqual(names(current.experiences), ["Discord bot"]);
  assert.deepEqual(names(current.goals), ["remote backend internship"]);
  assert.deepEqual(names(past.experiences), ["biology club"]);
  assert.equal(recentChanges.length, 4);
  assert.ok(recentChanges.every((c: { noteId: number }) => c.noteId === response.json().note.id));
});

test("repeated and conflicting notes create no duplicates and lose no history", async () => {
  const { send, profile } = setup();
  await send({ text: "I want to be a data scientist" });
  const repeat = await send({ text: "I want to be a data scientist" });
  assert.equal(repeat.statusCode, 200);
  assert.deepEqual(repeat.json().changes, []);

  // One existing goal: it is clear what changed.
  await send({ text: "I changed my mind, I want to be a designer" });
  let saved = await profile();
  assert.deepEqual(names(saved.current.goals), ["designer"]);
  assert.deepEqual(names(saved.past.goals), ["data scientist"]);

  // Two existing goals: it is not clear, so both stay and the response says so.
  await send({ text: "I want to be a teacher" });
  const unclear = await send({ text: "I changed my mind, I want to be a nurse" });
  assert.equal(unclear.json().warnings.length, 1);
  saved = await profile();
  assert.deepEqual(names(saved.current.goals), ["designer", "teacher", "nurse"]);

  // Extra words in a note must not hide which stored item it is about.
  await send({ text: "I joined the debate club" });
  await send({ text: "I quit the debate club because I have exams" });
  assert.deepEqual(names((await profile()).past.experiences), ["debate club"]);
  const rejoined = await send({ text: "I rejoined Debate Club!" });
  assert.equal(rejoined.json().changes[0].action, "reactivated");

  // A shorter name still ends the right item, but only when one item fits.
  await send({ text: "I joined the chess club" });
  await send({ text: "I quit chess" });
  assert.deepEqual(names((await profile()).current.experiences), ["debate club"]);
  await send({ text: "I joined chess club again" });
  await send({ text: "I joined the chess team" });
  const ambiguous = await send({ text: "I quit chess" });
  assert.deepEqual([ambiguous.json().changes.length, ambiguous.json().warnings.length], [0, 1]);
  assert.deepEqual(names((await profile()).current.experiences), ["debate club", "chess club", "chess team"]);

  // A goal described in the past is kept as an old goal, not ignored.
  await send({ text: "I wanted to become a software engineer before, but now I'm also interested in HR and project management." });
  const updated = await profile();
  assert.ok(names(updated.past.goals).includes("software engineer"));
  assert.deepEqual(names(updated.current.interests), ["HR", "project management"]);

  // A note the app cannot understand is reported, not silently accepted.
  const vague = await send({ text: "Had a busy week" });
  assert.deepEqual([vague.json().changes.length, vague.json().warnings.length], [0, 1]);

  // Two notes at once: the older one is slower, but the newer one must still win.
  const slow = setup(async (note) => {
    await setTimeout(note.includes("joined") ? 50 : 1);
    return ruleBasedExtractor(note);
  });
  await Promise.all([slow.send({ text: "I joined chess club" }), slow.send({ text: "I quit chess club" })]);
  const { current, past } = await slow.profile();
  assert.deepEqual([names(current.experiences), names(past.experiences)], [[], ["chess club"]]);
});

test("bad input and broken AI output are handled without losing the note", async () => {
  let aiReply: string | null = '{"operations": [{"action": "add", "cat'; // cut off mid-response
  const { send, profile } = setup(async (note) => aiReply ?? ruleBasedExtractor(note));

  for (const payload of [{}, { text: "   " }, { text: 42 }, { text: "a".repeat(2001) }]) {
    const response = await send(payload);
    assert.equal(response.statusCode, 400);
    assert.ok(response.json().error.message);
  }

  const invented = { action: "add", category: "skill", name: "Python", quote: "I know Python", reason: "Stated" };
  for (const reply of [aiReply, "null", JSON.stringify({ operations: [invented], goalChanged: false })]) {
    aiReply = reply;
    const failed = await send({ text: SAMPLE });
    assert.equal(failed.statusCode, 502);
    assert.equal(failed.json().error.noteId, 1);
    const saved = await profile();
    assert.deepEqual(saved.recentChanges, []);
    assert.equal(saved.unprocessedNotes[0].text, SAMPLE);
  }

  // One invented fact is left out with a warning. The supported one is kept.
  const supported = { action: "add", category: "interest", name: "chess", quote: "I enjoy chess", reason: "Stated" };
  const mixed = setup(async () => JSON.stringify({ operations: [supported, invented], goalChanged: false }));
  const partial = await mixed.send({ text: "I enjoy chess" });
  assert.deepEqual([names(partial.json().changes), partial.json().warnings.length], [["chess"], 1]);

  // The AI recovers and the student sends the same note again.
  aiReply = null;
  const retry = await send({ text: SAMPLE });
  assert.equal(retry.json().note.id, 1);
  assert.equal(retry.json().changes.length, 4);
  assert.deepEqual((await profile()).unprocessedNotes, []);
});
