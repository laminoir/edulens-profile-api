# How I used AI

I used Claude (in Claude Code) for most of this project. This file says what it did, what I did, and what went wrong.

## 1. Why did I use AI?

**What Claude did:** explained the brief, compared designs, wrote the code and tests, and drafted the README and this file.

**What I did:** I chose TypeScript and SQLite, so there is no database server to set up. I also decided the order of the work: understand the brief first, then study the problems, then compare solutions, then challenge the plan, and only then write code.

The table design and the rules for updating a profile came from Claude's proposals.

## 2. How did I use AI to think through the problem?

### Example 1: problems before solutions

My prompt:

> Do not jump to solutions yet. Identify the most important problems, explain why they matter, and distinguish facts from assumptions.

Claude's first design saved nothing when the AI returned broken JSON. Looking at the problems again showed that this would lose what the student wrote. Now the note is saved first, and sending it again retries it.

### Example 2: a student changes their mind

My prompt:

> Challenge every solution you have proposed.

The plan had no rule for "I changed my mind, I want design" when a student has several goals. Now the old goal is replaced only if there is exactly one. If there are more, all of them stay and the response includes a warning. The downside is that old goals can stay on the profile too long.

The same prompt also made the design smaller. Four item statuses became two, and a check for notes finishing out of order was left for later.

### Mistakes in the AI's code

After the tests passed, I had Claude use its own app like a real student, with 34 everyday notes. This showed mistakes the tests had missed:

| Note | What the first version did |
|---|---|
| "I quit the debate club because I have exams" | Saved a new ended item called "debate club because I have exams". The real debate club stayed active |
| "I used to love chess" | Added chess as a **current** interest |
| "My friend built a game in Unity" | Gave the friend's project to the student |
| "I built an app that helps people quit smoking" | Said the student had ended "smoking" |

The debate club mistake was the worst, because the profile looked fine but was wrong. The fix removes reasons and dates from names, checks that the sentence is about the student, and looks at who the verb belongs to. The debate club case is now in the automated tests.

To check that the new rules did not only fit those sentences, 10 new notes were written before running them. 8 of the 10 were right the first time. The README lists every note that still fails.

Claude found and fixed these mistakes. What I take from it is that passing tests did not mean the code understood the notes.

## 3. How would I go forward from here?

With 50,000 students and real AI calls, I expect these problems first:

1. **AI mistakes.** The debate club example shows why I put this first: a wrong update can look correct, so nobody notices it. I would collect more real examples, check them by hand, and test every prompt change against them. Students would confirm risky changes, such as ending a goal.
2. **Slow responses.** Many students may send notes at the same time. The API already saves the note first, so it could reply immediately and let a background worker do the AI call. Notes from the same student must still be handled in order.
3. **Cost and privacy.** The README estimates about $120 per week for 50,000 notes, based on token counts I assumed. Privacy matters more than that cost, because student notes are personal and free AI plans may use them to improve their products.

Before changing anything, I would measure how long AI calls take, how often they fail, and how often the result is wrong.
