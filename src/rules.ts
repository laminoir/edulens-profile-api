import type { Extraction, Extractor, Operation } from "./extraction.ts";
import { findSkills } from "./skills.ts";

// A small, predictable extractor. It understands a limited set of phrasings
// (listed in the README) and skips anything else instead of guessing.

const NEGATED = /\b(?:not|never|stopped|gave up|\w+n't)\b/i;
const END_GOAL = /\b(?:no longer want|(?:don't|do not) want(?=.*\banymore\b))(?: to)?(?: (?:be|become))?\s+(.+)/i;
const END_INTEREST = /\b(?:no longer interested in|lost interest in)\s+(.+)/i;
const END_EXPERIENCE = /\b(?:dropped out of|dropped|quit|resigned from)\s+(.+)/i;
const GOAL = /\b(?:want|hope|plan|aim|would like|'d like)\s+(?:to\s+)?(?:(?:be|become|get|find|land)\s+)?(.+)/i;
const INTEREST = /\b(?:interested in|passionate about|curious about|love|enjoy)\s+(.+)/i;
const EXPERIENCE = /\b(?:built|created|developed|launched|joined|rejoined|volunteered at|interned at|worked (?:at|on))\s+(.+)/i;
const USES_SKILL = /\b(?:learned|learnt|learning|know|use|used|using|practised|practiced|practicing)\b/i;
const CHANGED_MIND = /\bchanged my mind\b/i;

const clean = (s: string) =>
  s
    .replace(/^(?:an?|the|my|our)\s+/i, "")
    .replace(/\s+(?:now|anymore|instead)$/i, "")
    .trim();

function splitClauses(note: string): string[] {
  return note
    .split(/[.!?;]+(?:\s|$)|[,\n]+|\s+(?:and|but)\s+/i)
    .map((s) => s.replace(/^(?:and|but)\s+/i, "").trim())
    .filter(Boolean);
}

export function extractWithRules(note: string): Extraction {
  const operations: Operation[] = [];
  let goalChanged = false;
  let listingSkills = false; // lets "I know Python and SQL" carry over to "SQL"

  const push = (action: Operation["action"], category: Operation["category"], name: string, reason: string, quote = name) => {
    if (name) operations.push({ action, category, name, quote, reason });
  };

  for (const clause of splitClauses(note.replace(/[‘’]/g, "'"))) {
    const wasListingSkills: boolean = listingSkills;
    listingSkills = false;
    let match: RegExpMatchArray | null;

    if ((match = clause.match(END_GOAL))) {
      push("end", "goal", clean(match[1]!), "Student no longer wants this", clause);
    } else if ((match = clause.match(END_INTEREST))) {
      push("end", "interest", clean(match[1]!), "Student lost interest", clause);
    } else if (NEGATED.test(clause)) {
      continue; // "I haven't dropped chess" must not end chess
    } else if (CHANGED_MIND.test(clause)) {
      goalChanged = true;
    } else if ((match = clause.match(END_EXPERIENCE))) {
      push("end", "experience", clean(match[1]!), "Student stopped doing this", clause);
    } else if ((match = clause.match(GOAL))) {
      const [wanted, replaced] = match[1]!.split(/\s+instead of\s+/i);
      push("add", "goal", clean(wanted!), "Student stated this goal", clause);
      if (replaced) push("end", "goal", clean(replaced), "Replaced by another goal", clause);
      else if (/\binstead$/i.test(clause)) goalChanged = true;
    } else if ((match = clause.match(INTEREST))) {
      push("add", "interest", clean(match[1]!), "Student stated this interest", clause);
    } else {
      const skills = findSkills(clause);
      if ((match = clause.match(EXPERIENCE))) {
        // "a Discord bot in TypeScript" is the project "Discord bot" plus a skill.
        const project = match[1]!.replace(/\s+(?:in|using|with)\s+(.+)$/i, (tail, tool) => (findSkills(tool).length ? "" : tail));
        push("add", "experience", clean(project), "Student described this experience", clause);
        listingSkills = skills.length > 0;
      } else {
        const isBareSkill = skills.length === 1 && skills[0]!.quote.length === clause.length;
        listingSkills = USES_SKILL.test(clause) || (wasListingSkills && isBareSkill);
      }
      if (listingSkills) for (const s of skills) push("add", "skill", s.name, "Student used or is learning this", clause);
    }
  }
  return { operations, goalChanged };
}

export const ruleBasedExtractor: Extractor = async (note) => JSON.stringify(extractWithRules(note));
