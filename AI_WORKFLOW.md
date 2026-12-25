# How I used AI

I used Claude (in Claude Code) as my main tool for this project. I did not ask for code straight away. I worked in steps, and had the plan challenged and the app tested with realistic notes.

## 1. Why did I use AI?

I used AI because I wanted to compare different ideas before choosing one, and I wanted something that would check and challenge the work.

**What I decided:** I chose TypeScript and SQLite, so anyone can run the project without a database server. I also set the order of the work: understand the brief, study the problems, compare solutions, challenge the plan, and only then build.

**What I used Claude for:** explaining the brief, comparing designs, writing the code and tests, and drafting the documentation. Claude proposed the table design and update rules, and I had it challenge them before any code was written.

## 2. How did I use AI to think through the problem?

### Example 1: problems before solutions

My prompt:

> Do not jump to solutions yet. Identify the most important problems, explain why they matter, and distinguish facts from assumptions.

Claude's first design saved nothing when the AI returned broken JSON. Looking at the problems again showed that this would lose what the student wrote. Now the note is saved first, and sending it again retries it.

### Example 2: a student changes their mind

My prompt:

> Challenge every solution you have proposed.

The plan had no rule for "I changed my mind, I want design" when a student has several goals. Now the old goal is replaced only if there is exactly one. If there are more, all of them stay and the response includes a warning. The downside is that old goals can stay on the profile too long.

The same prompt also made the design smaller. Four item statuses became two.

### A mistake my own note exposed

I wrote this note, and Claude ran it through the app:

> I wanted to become a software engineer before, but now I'm also interested in HR and project management.

The app saved HR and project management, but ignored software engineering completely. We looked at three options: ignore it, save it as a current goal, or save it as an old goal. I chose an old goal. "Before" describes the past, and old goals are still part of a student's journey.

My note taught me three things. Passing tests doesn't always mean the app works well. Real people write in ways the app doesn't expect. And a small word like "before" can change the meaning.

Claude showed me what the app had saved and changed the rule after I decided. My note is now in the automated tests. The rule needs a word such as "before", because "I always wanted to be a pilot" does not mean the goal is over.

### More mistakes in the AI's code

All the tests passed, but I did not stop there. I had Claude use the app like a real student, with 34 everyday notes. This exposed mistakes the tests had missed:

| Note | What the first version did |
|---|---|
| "I quit the debate club because I have exams" | Saved a new ended item called "debate club because I have exams". The real debate club stayed active |
| "I used to love chess" | Added chess as a **current** interest |
| "My friend built a game in Unity" | Gave the friend's project to the student |
| "I built an app that helps people quit smoking" | Said the student had ended "smoking" |

The debate club mistake was the worst, because the profile looked fine but was wrong. The fix removes reasons and dates from names, checks that the sentence is about the student, and looks at who the verb belongs to. The debate club case is now in the automated tests.

Fixing sentences one by one can hide the real quality, so new notes were written with the expected answers decided before running them. Over three rounds, 27 of 40 were right the first time (68%). That is lower than the regression check suggests, so the README reports it as the honest figure. Those rounds also showed that a failed note was invisible in the profile. It is now listed there.

A final review found one more problem: with a slow AI, "I joined chess club" could finish after "I quit chess club" and win. Each student's notes are now processed in order. The new test was checked by removing the fix and confirming that it fails.

I then asked Claude to review its own work as a strict hiring manager. It found that after "I joined the chess club" and "I quit chess", the student was still in the club. It also found that one invented quote made the app throw away the whole AI reply, including any correct facts. Real Gemini had already triggered this twice. Both are fixed and tested.

Passing tests did not mean the code understood the notes, so checking against realistic notes is now part of the project.

### Trying real AI

I also connected Google Gemini as an option, and had Claude compare it with the rules on the same 51 made-up notes. Gemini got 37 exactly right and the rules got 42, but the rules had been improved using those notes.

Gemini missed the Discord bot in the brief's own example. A clearer prompt fixed that, but the total was then 34 and 35 in two runs, partly because Gemini worded some answers differently. Fixing one example did not make the AI better overall, so every prompt change needs to be checked against all the notes.

## 3. How would I go forward from here?

With 50,000 students and real AI calls, I would work on these problems in this order:

1. **Privacy.** Students may share personal thoughts and sensitive information in their notes. Their data should be protected, and they should know how their information is being used before it is sent to an external AI service. In practice, that means asking for permission first, removing names and contact details where possible, and choosing a provider whose rules are suitable for students. Free AI plans may use notes to improve their products, so I would not use one for real students.
2. **AI mistakes.** A wrong update can look correct, as the debate club example shows. I would collect more real examples, check them by hand, and test every prompt change against them. Students would confirm risky changes, such as ending a goal.
3. **Slow responses and cost.** The API already saves the note first, so it could reply immediately and let a background worker do the AI call. Each student's notes are handled in order on one server, but several servers would need a shared queue. In my test, Gemini usually took 1 to 3 seconds per note, and some calls had to be retried. The README estimates about $16 per week for 50,000 notes, based on the tokens measured in that test.

Before changing anything, I would repeat these measurements with more notes: how long AI calls take, how often they fail, and how often the result is wrong.
