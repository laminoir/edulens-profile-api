// Runs the same notes through the rules and real AI: npm run compare [notes file]
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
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

// USD per million tokens for gemini-3.5-flash-lite, checked 25 December 2026.
const PRICE = model === "gemini-3.5-flash-lite" ? { input: 0.3, output: 2.5 } : null;

const file = process.argv[2] ?? new URL("./notes.json", import.meta.url);
const notes: { note: string; expected: string[] }[] = JSON.parse(readFileSync(file, "utf8"));

const label = (s: string) => s.toLowerCase().replace(/: (?:an?|the|my) /, ": ");
const describe = (e: Extraction) =>
  e.operations.map((op) => label(`${op.action} ${op.category}: ${op.category === "skill" ? canonicalSkill(op.name) : op.name}`));

const score = () => ({ exact: 0, missing: 0, unexpected: 0 });
const totals = { rules: score(), ai: score() };
const times: number[] = [];
let failures = 0;
let retries = 0;
let inputTokens = 0;
let outputTokens = 0;

function check(who: "rules" | "ai", expected: string[], actual: string[]) {
  const missing = expected.filter((x) => !actual.includes(x));
  const unexpected = actual.filter((x) => !expected.includes(x));
  totals[who].missing += missing.length;
  totals[who].unexpected += unexpected.length;
  if (missing.length || unexpected.length) return `  ${who}: missing [${missing.join("; ")}], unexpected [${unexpected.join("; ")}]`;
  totals[who].exact++;
  return "";
}

async function compare({ note, expected }: (typeof notes)[number]) {
  const wanted = expected.map(label);
  const lines = [note, check("rules", wanted, describe(extractWithRules(note)))];
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    try {
      const reply = await askGemini(note, apiKey!, model);
      times.push(performance.now() - started);
      inputTokens += reply.inputTokens;
      outputTokens += reply.outputTokens;
      lines.push(check("ai", wanted, describe(parseExtraction(reply.text, note))));
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Busy or rate limited: wait a minute and try again, but count it.
      if (attempt < 3 && /status (429|503)|timeout/.test(message)) {
        retries++;
        await sleep(60_000);
        continue;
      }
      failures++;
      lines.push(`  ai: failed (${message})`);
      break;
    }
  }
  return lines.filter(Boolean).join("\n");
}

// Start notes at a steady pace, because free plans limit requests per minute.
const perMinute = Number(process.env.NOTES_PER_MINUTE || 5);
const reports = await Promise.all(
  notes.map(async (item, i) => {
    await sleep((i * 60_000) / perMinute);
    return compare(item);
  }),
);
console.log(reports.join("\n"));

console.log(`\n${notes.length} notes, model ${model}`);
console.table(totals);
console.log(`Notes the AI failed on: ${failures}. Retries needed: ${retries}`);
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
