import type { Extraction, Extractor, Operation } from "./extraction.ts";
import { findSkills } from "./skills.ts";

// A small, predictable extractor. It understands a limited set of phrasings
// (listed in the README) and skips anything else instead of guessing.

// The verb must belong to the student: "I quit chess", not "an app that helps people quit smoking".
const I_DID = String.raw`^(?:.*\bI(?:'ve| have)?\s+|we\s+)?(?:(?:just|also|now|recently|finally)\s+)*`;

const ABOUT_SOMEONE_ELSE = /^(?:he|she|they|my (?:friend|brother|sister|mother|mom|father|dad|cousin|classmate|teacher|parent)s?)\b/i;
const NEGATED = /\b(?:not|never|stopped|gave up|\w+n't)\b/i;
const END_GOAL = /\b(?:no longer want|(?:don't|do not) want(?=.*\banymore\b))(?: to)?(?: (?:be|become))?\s+(.+)/i;
// "I wanted to be a pilot before" is an old goal. "I always wanted to be a pilot" is not.
const PAST_GOAL = /\b(?:used to want to|wanted to(?=.*\b(?:before|previously|originally|at first)\b)|(?:previously|originally|at first),? I wanted to) (?:be|become)\s+(.+)/i;
const END_INTEREST =
  /\b(?:no longer (?:interested in|love|enjoy)|lost interest in|not interested in(?=.*\banymore\b)|used to (?:love|enjoy)|(?:don't|do not) (?:love|enjoy)(?=.*\banymore\b))\s+(.+)/i;
const END_EXPERIENCE = new RegExp(String.raw`${I_DID}(?:dropped out of|dropped|quit|resigned from|left(?=.*\b(?:club|team|society|group|band|job|internship|course|university)\b))\s+(.+)`, "i");
// "stopped" normally cancels a clause, but these phrasings do end an activity.
const STOPPED_ATTENDING = new RegExp(String.raw`${I_DID}stopped (?:going to|attending)\s+(.+)`, "i");
const GOAL =
  /\b(?:(?:want|would like|'d like)(?:\s+to)?|(?:hope|plan|aim|goal is)\s+to)\s+(?:(?:be|become|get|find|land)\s+(?!better\b))?(.+)/i;
const INTEREST = /\b(?:interested in|passionate about|curious about|love|enjoy)\s+(?!my\b|you\b)(.+)/i;
const EXPERIENCE = new RegExp(
  String.raw`${I_DID}(?:built|created|made(?=\s+(?:an?|my)\s)(?!\s+(?:an?|my)\s+(?:friend|mistake|decision|plan|choice)\b)|developed|launched|joined|rejoined|won|started(?!\s+(?:to|learning|using)\b)|volunteered at|interned at|worked (?:at|on))\s+(.+)`,
  "i",
);
// "a website" or "a mobile app in React", straight after another experience.
const ANOTHER_THING = /^an? [\w-]+(?: [\w-]+)?(?: (?:in|using|with) .+)?$/i;
const USES_SKILL = /\b(?:learned|learnt|learning|good at|know|use|used|using|practised|practiced|practicing)\b/i;
const CHANGED_MIND = /\bchanged my mind\b/i;

const clean = (s: string) =>
  s
    .replace(/^(?:an?|the|my|our)\s+/i, "")
    // Reasons and dates are not part of the name. Keeping them would stop
    // "debate club because I have exams" from matching the stored "debate club".
    .replace(/\s+(?:because|since|as I|so that)\s.*$/i, "")
    .replace(/\s+(?:yesterday|today|(?:last|this|next) (?:week|month|term|semester|summer|year))$/i, "")
    .replace(/\s+(?:now|again|anymore|instead|before|previously|originally|at first)$/i, "")
    .trim();

// "part-time job to focus on exams" is "part-time job"; "magazine as an editor" is "magazine".
const cleanActivity = (s: string) => clean(s.replace(/\s+(?:to [a-z]+|as an?)\b.*$/i, ""));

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
  let listingInterests = false; // the same for "I love physics and math"
  let listingExperiences = false; // and for "I built a robot and a website"

  const push = (action: Operation["action"], category: Operation["category"], name: string, reason: string, quote = name) => {
    if (name) operations.push({ action, category, name, quote, reason });
  };

  for (const clause of splitClauses(note.replace(/[‘’]/g, "'"))) {
    const wasListingSkills: boolean = listingSkills;
    const wasListingInterests: boolean = listingInterests;
    const wasListingExperiences: boolean = listingExperiences;
    listingSkills = false;
    listingInterests = false;
    listingExperiences = false;
    let match: RegExpMatchArray | null;

    if (ABOUT_SOMEONE_ELSE.test(clause)) {
      continue;
    } else if ((match = clause.match(END_GOAL))) {
      push("end", "goal", clean(match[1]!), "Student no longer wants this", clause);
    } else if (!NEGATED.test(clause) && (match = clause.match(PAST_GOAL))) {
      push("end", "goal", clean(match[1]!), "Student wanted this in the past", clause);
    } else if ((match = clause.match(END_INTEREST))) {
      push("end", "interest", clean(match[1]!), "Student lost interest", clause);
    } else if ((match = clause.match(STOPPED_ATTENDING))) {
      push("end", "experience", cleanActivity(match[1]!), "Student stopped doing this", clause);
    } else if (NEGATED.test(clause)) {
      continue; // "I haven't dropped chess" must not end chess
    } else if (CHANGED_MIND.test(clause)) {
      goalChanged = true;
    } else if ((match = clause.match(END_EXPERIENCE))) {
      push("end", "experience", cleanActivity(match[1]!), "Student stopped doing this", clause);
    } else if ((match = clause.match(GOAL))) {
      const [wanted, replaced] = match[1]!.split(/\s+instead of\s+/i);
      push("add", "goal", clean(wanted!), "Student stated this goal", clause);
      if (replaced) push("end", "goal", clean(replaced), "Replaced by another goal", clause);
      else if (/\binstead$/i.test(clause)) goalChanged = true;
    } else if ((match = clause.match(INTEREST))) {
      push("add", "interest", clean(match[1]!), "Student stated this interest", clause);
      listingInterests = true;
    } else if (wasListingInterests && /^[\w+#.-]+(?: [\w+#.-]+)?$/.test(clause)) {
      push("add", "interest", clean(clause), "Student stated this interest", clause);
      listingInterests = true;
    } else {
      const skills = findSkills(clause);
      const experience = clause.match(EXPERIENCE)?.[1] ?? (wasListingExperiences && ANOTHER_THING.test(clause) ? clause : null);
      if (experience) {
        // "a Discord bot in TypeScript" is the project "Discord bot" plus a skill.
        const project = experience.replace(/\s+(?:in|using|with)\s+(.+)$/i, (tail, tool) => (findSkills(tool).length ? "" : tail));
        push("add", "experience", cleanActivity(project), "Student described this experience", clause);
        listingSkills = skills.length > 0;
        listingExperiences = true;
      } else {
        const isBareSkill = skills.length === 1 && skills[0]!.quote.length === clause.replace(/^(?:a bit of|a little|some|basic)\s+/i, "").length;
        listingSkills = USES_SKILL.test(clause) || (wasListingSkills && isBareSkill);
      }
      if (listingSkills) for (const s of skills) push("add", "skill", s.name, "Student used or is learning this", clause);
    }
  }
  return { operations, goalChanged };
}

export const ruleBasedExtractor: Extractor = async (note) => JSON.stringify(extractWithRules(note));
