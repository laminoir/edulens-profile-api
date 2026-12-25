import { readFileSync } from "node:fs";
import { extractWithRules } from "../src/rules.ts";

const notes: { note: string; expected: string[] }[] = JSON.parse(readFileSync(new URL("./notes.json", import.meta.url), "utf8"));
let passed = 0;
for (const { note, expected } of notes) {
  const actual = extractWithRules(note).operations.map((op) => `${op.action} ${op.category}: ${op.name}`);
  const ok = JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
  if (ok) passed++;
  console.log(`${ok ? "PASS" : "MISS"}  ${note}`);
  if (!ok) console.log(`      expected: ${expected.join("; ") || "nothing"}\n      got:      ${actual.join("; ") || "nothing"}`);
}
console.log(`\n${passed} of ${notes.length} notes extracted exactly as expected`);
