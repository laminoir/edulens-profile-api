// Runs the same notes through the rules and real AI: npm run compare [notes file]
import { existsSync, readFileSync } from "node:fs";
import { parseExtraction, type Extraction } from "../src/extraction.ts";
import { askGemini, DEFAULT_MODEL } from "../src/gemini.ts";
import { extractWithRules } from "../src/rules.ts";
import { canonicalSkill } from "../src/skills.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
if (!apiKey) {
  console.error("Set GEMINI_API_KEY in .env first. Use made-up notes only: free AI plans may use what you send.");
  process.exit(1);
}

// USD per million tokens for gemini-4-hydrogen, checked 25 December 2026.
const PRICE = model === DEFAULT_MODEL ? { input: 1.5, output: 7.5 } : null;

const file = process.argv[2] ?? new URL("./notes.json", import.meta.url);
const notes: { note: string; expected: string[] }[] = JSON.parse(readFileSync(file, "utf8"));

const label = (s: string) => s.toLowerCase().replace(/: (?:an?|the|my) /, ": ");
const describe = (e: Extraction) =>
  e.operations.map((op) => label(`${op.action} ${op.category}: ${op.category === "skill" ? canonicalSkill(op.name) : op.name}`));

const score = () => ({ exact: 0, missing: 0, unexpected: 0 });
const totals = { rules: score(), ai: score() };
const times: number[] = [];
let failures = 0;
let inputTokens = 0;
let outputTokens = 0;

function check(who: "rules" | "ai", expected: string[], actual: string[]) {
  const missing = expected.filter((x) => !actual.includes(x));
  const unexpected = actual.filter((x) => !expected.includes(x));
  totals[who].missing += missing.length;
  totals[who].unexpected += unexpected.length;
  if (!missing.length && !unexpected.length) totals[who].exact++;
  else console.log(`  ${who}: missing [${missing.join("; ")}], unexpected [${unexpected.join("; ")}]`);
}

for (const { note, expected } of notes) {
  console.log(note);
  const wanted = expected.map(label);
  check("rules", wanted, describe(extractWithRules(note)));

  const started = performance.now();
  try {
    const reply = await askGemini(note, apiKey, model);
    times.push(performance.now() - started);
    inputTokens += reply.inputTokens;
    outputTokens += reply.outputTokens;
    check("ai", wanted, describe(parseExtraction(reply.text, note)));
  } catch (error) {
    failures++;
    console.log(`  ai: failed (${error instanceof Error ? error.message : error})`);
  }
}

console.log(`\n${notes.length} notes, model ${model}`);
console.table(totals);
console.log(`AI calls or replies that failed: ${failures}`);
if (times.length) {
  times.sort((a, b) => a - b);
  console.log(`AI time: median ${Math.round(times[Math.floor(times.length / 2)]!)} ms, slowest ${Math.round(times.at(-1)!)} ms`);
  console.log(`Tokens per note: ${Math.round(inputTokens / times.length)} in, ${Math.round(outputTokens / times.length)} out (including thinking)`);
  if (PRICE) {
    const perNote = (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6 / times.length;
    console.log(`Paid-tier cost: $${perNote.toFixed(5)} per note, $${(perNote * 50_000).toFixed(2)} for 50,000 notes`);
  }
}
console.log("Read the differences above: another wording for the same fact counts as a mismatch.");
