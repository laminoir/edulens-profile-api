// Canonical skill name -> other spellings. Kept short on purpose: a missing skill
// is easy to add, while a loose match could merge Java and JavaScript.
const SKILLS: Record<string, string[]> = {
  TypeScript: ["ts"],
  JavaScript: ["js"],
  Python: [],
  Java: [],
  "C++": ["cpp"],
  "C#": ["csharp"],
  Rust: [],
  Golang: [],
  SQL: [],
  HTML: [],
  CSS: [],
  React: ["react.js", "reactjs"],
  "Node.js": ["nodejs", "node"],
  Git: [],
  Docker: [],
  PostgreSQL: ["postgres"],
  MongoDB: ["mongo"],
  SQLite: [],
  Figma: [],
  Excel: [],
  Photoshop: [],
  "public speaking": [],
};

const canonicalBySpelling = new Map<string, string>();
for (const [name, aliases] of Object.entries(SKILLS)) {
  for (const spelling of [name, ...aliases]) canonicalBySpelling.set(spelling.toLowerCase(), name);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const spellings = [...canonicalBySpelling.keys()].sort((a, b) => b.length - a.length).map(escape);
const SKILL_PATTERN = new RegExp(`(?<![\\w.])(?:${spellings.join("|")})(?![\\w+#])`, "gi");

export const canonicalSkill = (name: string) => canonicalBySpelling.get(name.toLowerCase()) ?? name;

export function findSkills(text: string): { name: string; quote: string }[] {
  return [...text.matchAll(SKILL_PATTERN)].map(([quote]) => ({ name: canonicalSkill(quote), quote }));
}
