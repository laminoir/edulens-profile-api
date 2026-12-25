# EduLens Profile API

A small API that turns short student notes into a structured profile, and shows which note caused each change.

**Stack:** TypeScript, Fastify, Zod, SQLite. No AI key or database server is needed.

## Run it

Requires Node.js 22 or newer.

```bash
npm install
npm start
```

The server listens on `http://localhost:3000`. To change the port or database path, copy `.env.example` to `.env`.

```bash
npm test             # 3 automated tests
npm run check:notes  # runs the extractor on 51 varied notes, including ones it gets wrong
```

## Try both endpoints

**Send a note**

```bash
curl -X POST http://localhost:3000/students/maya/updates \
  -H "Content-Type: application/json" \
  -d '{"text":"I dropped biology club, built a Discord bot in TypeScript, and now want a remote backend internship."}'
```

**Read the profile**

```bash
curl http://localhost:3000/students/maya/profile
```

Shortened response:

```json
{
  "studentId": "maya",
  "current": {
    "skills": [{ "name": "TypeScript", "lastChangedByNote": 1 }],
    "interests": [],
    "experiences": [{ "name": "Discord bot", "lastChangedByNote": 1 }],
    "goals": [{ "name": "remote backend internship", "lastChangedByNote": 1 }]
  },
  "past": { "experiences": [{ "name": "biology club", "lastChangedByNote": 1 }] },
  "recentChanges": [
    {
      "action": "ended",
      "category": "experience",
      "name": "biology club",
      "reason": "Student stopped doing this",
      "quote": "I dropped biology club",
      "noteId": 1
    }
  ]
}
```

**Send something invalid**

```bash
curl -X POST http://localhost:3000/students/maya/updates \
  -H "Content-Type: application/json" -d '{"text":"   "}'
```

```json
{ "error": { "code": "INVALID_INPUT", "message": "The note is empty" } }
```

**Prefer Postman?** Import `postman_collection.json` and run the requests from top to bottom. It uses your local server. To use the live demo instead, set `baseUrl` to `https://edulens-profile-api.onrender.com`. That address has no web page, so opening it in a browser only lists the two endpoints. The demo runs on a free plan, so the first request can take about a minute and saved notes are cleared when it sleeps. Use made-up notes only.

| Status | Meaning |
|---|---|
| 201 | New note saved and processed |
| 200 | Profile returned, or the note matched the student's latest one and was reused |
| 400 | Empty, too long (over 2,000 characters) or malformed input |
| 404 | No notes have been received for this student |
| 413 | The request is larger than 64 KB |
| 502 | Extraction failed. The note is saved, the profile is unchanged, and sending it again retries it |

## Optional: use real AI

The rules are the default, so no key is needed. To use Google Gemini instead, copy `.env.example` to `.env` and set `GEMINI_API_KEY`. Then:

```bash
npm start            # notes are now extracted by Gemini
npm run compare      # runs the sample notes through both, with mistakes, time, tokens and cost
```

Use made-up notes only. Google may use free-tier content to improve its products, and [its terms](https://ai.google.dev/gemini-api/terms) do not allow the API in services likely to be accessed by under-18s. The request asks Google not to store the interaction.

If the AI fails, the API returns 502 and keeps the note. It does not quietly switch to the rules, because the quality of a profile would then change without anyone knowing.

**How it compares.** Both read the same 51 made-up notes on 25 December 2026, using `gemini-3.5-flash-lite` on the free tier:

| | Exact matches | Typical time |
|---|---|---|
| Rules | 42 of 51 | almost instant |
| Gemini, first prompt | 37 of 51 | 1.1 s |
| Gemini, clearer prompt (current), two runs | 34 and 35 of 51 | 3.2 s and 1.3 s |

This does not show that the rules are better. They were improved using these notes, and an exact match also rejects different wording, such as "Rust" instead of "learn Rust". With the first prompt, Gemini got 8 of the 9 notes the rules miss exactly right.

- The first prompt missed the Discord bot in the brief's own example. The clearer prompt fixed that, but other notes got worse, so it is not better overall. These are only three runs, and the same prompt gave different answers and speeds each time.
- Every run turned "I want to quit the swimming team" into a team the student had already left.
- In each run, one reply quoted words that were not in the note. In the first two runs the whole reply was rejected. Now only the unsupported fact is left out, and the last run kept the rest.
- Some calls were refused or timed out because the service was busy, and had to be retried.

`npm run compare` starts 5 notes a minute, because free plans have low limits. Set `NOTES_PER_MINUTE` to change this.

## How it works

1. **Validate** the request.
2. **Save the note.** It is the only thing that cannot be recreated.
3. **Extract** a list of `add` and `end` operations, one note at a time per student, with a 15-second limit.
4. **Check the result** as untrusted data: valid JSON, expected shape, and a quote from the note behind every change. A change without one is left out with a warning. If none has one, the whole result is rejected.
5. **Update the profile and change log** in one transaction.

| Table | Purpose |
|---|---|
| `students` | One row per student |
| `notes` | Every accepted note, with its processing status |
| `profile_items` | Current state. Items are `active` or `ended`, never deleted |
| `profile_changes` | What changed, why, and the note and words behind it |

A unique constraint on student, category and normalized name lets the database itself prevent duplicate items.

## Decisions

**Ending is not deleting.** Leaving biology club changes the present, not the past. If the club was never recorded, it is added directly to `past`, because the note proves it once existed.

**Goals are kept unless the note is clear.** "I also want to teach" adds a goal, and "design instead of data science" replaces one. "I changed my mind, I want design" replaces the old goal only if there is exactly one. With several, all are kept and the response includes a warning. An extra goal is easy to notice; one that disappears by mistake is not.

**Only the latest note is checked for repeats.** This absorbs retries and double-clicks. Rejecting every repeat would stop a student from returning to an earlier goal in the same words.

**Notes from one student are processed in arrival order.** Otherwise a slow "I joined chess club" could finish after "I quit chess club" and win. Students never wait for each other, but one stuck note can delay the same student's next note by up to 15 seconds.

**A shorter name can end a longer one.** "I quit chess" ends the stored "chess club" if it is the only match. With two matches, both are kept and the response includes a warning. Skills need an exact name, because "React" is not "React Native".

**A matching quote is not proof.** It catches invented facts and explains each change, but a real quote can still be misunderstood.

**A failed note is visible.** GET lists it under `unprocessedNotes`. Otherwise a student could believe a note had been counted when it had not.

**Alternatives I did not use:**

| Option | Why not here |
|---|---|
| One JSON profile per student | Simple, but duplicates and history become hard to control |
| Rebuilding the profile from events | Complete history, but too much machinery for two endpoints |
| Trusting an AI confidence score | Models [tend to be overconfident](https://arxiv.org/abs/2306.13063) |
| Fuzzy name matching | Would catch typos, but could merge Java and JavaScript |

**Assumptions where the brief is silent:** the first note creates the student, "recent" means the last 20 changes, and a note with nothing recognizable is saved, with a warning in the response instead of changes.

## Known limits

The extractor uses rules. It understands phrasings such as:

- **Experiences:** built, created, made (a project), developed, launched, joined, started, won, volunteered at, interned at, worked on
- **Endings:** dropped, quit, resigned from, stopped going to, left (a club, team, job or course), no longer interested in, used to love, no longer want, wanted to be (with "before" or "at first")
- **Goals:** want, hope to, plan to, aim to, would like, my goal is to
- **Interests:** interested in, passionate about, love, enjoy
- **Skills:** a short list in `src/skills.ts`, when the student says they use, know, are learning or are good at them

**How well does it work?** On 40 notes it had never seen, it got **27 exactly right (68%)** the first time each was run. Of the 13 misses, 9 left something out and 4 saved a name with extra or wrong words. None added a fact about someone else.

The rules were improved after those runs, so the 51 notes in `scripts/notes.json` are now a regression check (42 pass), not a measure of accuracy. They were also written for this project, not by real students. Some that still fail:

| Note | Problem |
|---|---|
| "I got accepted into a summer research program!" | Unknown phrasing, so nothing is extracted |
| "Thinking about switching from law to medicine." | Unknown phrasing, so nothing is extracted |
| "We won second place in the robotics competition." | Saved as "second place in the robotics competition" |
| "I dropped my phone yesterday." | **Wrong:** recorded as an ended experience |

The last one matters most, because the profile looks correct but is not. Rules are enough to demonstrate the API, but not to understand real students. More limits:

- Only shorter names are matched. "I quit the school chess club" does not end a stored "chess club".
- Other ways of saying the same thing are missed, such as "I'd rather be an engineer" or "I am no longer in the robotics club". The response warns that nothing was recognized.
- Goals are cut at "and": "a job in research and development" becomes "job in research".
- Note order is kept in memory, so it works for one running server. Several servers would need a shared queue.
- Failed notes are not retried automatically. The profile lists them under `unprocessedNotes`, so they can be sent again.

There is no authentication, as the brief asks, so this should not hold real student data yet.

## Next steps: 50,000 students and real AI calls

Apart from the token counts under Cost, these are estimates to test, not measurements. The API already logs extraction time and the number of changes per note, which gives a starting point.

**1. Privacy.** Students may share personal thoughts and sensitive information, so they should know how it is used before it reaches an outside AI service. [Gemini's terms](https://ai.google.dev/gemini-api/terms), for example, say not to submit personal information to the free tier, and do not allow use in services likely to be accessed by under-18s.
*Change:* ask for permission before sending a note, remove names and contact details where possible, and choose a provider whose terms fit students. Students also need a way to delete their notes, which this version does not have.

**2. AI mistakes.** Google's own documentation warns that output can match a schema and still be [semantically incorrect](https://ai.google.dev/gemini-api/docs/structured-output).
The rules already miss about a third of new notes, so they would be replaced by an AI model that has to beat them on the same notes.
*Change:* grow `notes.json` into a larger set reviewed by people, and run it before every prompt or model change. Ask students to confirm only the risky changes, such as ending a goal.

**3. Slow responses.** At one note per student per week, the average is only 50,000 ÷ 604,800 seconds ≈ 0.08 notes per second. Bursts are the real problem. If 5,000 students write within 10 minutes and each AI call takes 3 seconds, about 8.3 × 3 = 25 calls are in progress at once.
*Change:* return `202 Accepted` after saving the note and let a background worker process `pending` notes. The status column already supports this. Each student's notes must still be processed in order, so the in-memory queue would become a shared one. With several workers I would also move to PostgreSQL, because SQLite allows [one write transaction at a time](https://www.sqlite.org/lang_transaction.html).

**4. Cost.** In the comparison, Gemini used about 330 input and 90 output tokens per note. At [the listed price](https://ai.google.dev/gemini-api/docs/pricing) of $0.30 and $2.50 per million tokens (checked 25 December 2026), 50,000 notes would cost about $5 + $11 = **$16 per week**. A stronger model, longer notes and retries would cost more.
*Change:* record tokens per note and set a budget alert.

## AI use

I used Claude throughout this project. [AI_WORKFLOW.md](AI_WORKFLOW.md) explains how, including the mistakes that testing exposed.
