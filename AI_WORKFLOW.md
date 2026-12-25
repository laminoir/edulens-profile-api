# How I used AI

I used Claude (in Claude Code) as my main tool. I did not ask for code straight away. I had the plan challenged first, and the app tested with realistic notes.

## 1. Why did I use AI?

I used AI because I wanted to compare different ideas before choosing one, and I wanted something that would check and challenge the work.

**What I decided:** I chose TypeScript and SQLite, so anyone can run the project without a database server. I also set the order of the work: understand the brief, study the problems, compare solutions, challenge the plan, and only then build.

**What I used Claude for:** I used Claude to compare designs, to learn how to build the project, explore possible solutions, and get feedback to identify mistakes ,improve the overall quality of my work and draft the documentation. It proposed the table design and update rules and I had it challenge them before any code was written. That made the design simpler and exposed a missing rule for students who change their mind.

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

I wrote this note (shortened here), and Claude ran it through the app:

> I wanted to become a software engineer before, but now I'm also interested in HR and project management.

The app saved HR and project management, but ignored software engineering completely. We looked at three options: ignore it, save it as a current goal, or save it as an old goal. I chose an old goal. "Before" describes the past, and old goals are still part of a student's journey.

My note taught me three things. Passing tests doesn't always mean the app works well. Real people write in ways the app doesn't expect. And a small word like "before" can change the meaning.

Claude changed the rule after I decided, and my note is now in the automated tests.

### More mistakes in the AI's code

All the tests passed, but I did not stop there. I had Claude use the app like a real student, with 34 everyday notes, and later review its own work as a strict hiring manager. This exposed mistakes the tests had missed:

| Note | What went wrong |
|---|---|
| "I quit the debate club because I have exams" | The app ended "debate club because I have exams". The real debate club stayed active |
| "My friend built a game in Unity" | The student got the friend's project |
| "I joined the chess club", then "I quit chess" | The student was still in the club |

These are the worst kind of mistake, because the profile looks fine but is wrong. All three are fixed. On 40 notes it had never seen, the app got 27 right the first time (68%), so I know it still misses things.

### Trying real AI

I also created a Gemini key, and had Claude connect it and compare it with the rules on the same 51 made-up notes. Gemini got 37 exactly right and the rules got 42, but the rules had been improved using those notes.

Gemini missed the Discord bot in the brief's own example. A clearer prompt fixed that, but the total was then 34 and 35 in two runs. Fixing one example did not make the AI better overall, so every prompt change needs to be checked against all the notes.

## 3. How would I go forward from here?

With 50,000 students and real AI calls, I would work on these problems in this order:

1. **Privacy.** Students may share personal thoughts and sensitive information in their notes. Their data should be protected, and they should know how their information is being used before it is sent to an external AI service. In practice, that means asking for permission first, removing names and contact details where possible, and choosing a provider whose rules are suitable for students. Free AI plans may use notes to improve their products, so I would not use one for real students.
2. **AI mistakes.** A wrong update can look correct, as the debate club example shows. I would collect more real examples, check them by hand, and test every prompt change against them. Students would confirm risky changes, such as ending a goal.
3. **Slow responses and cost.** The API already saves the note first, so it could reply immediately and let a background worker do the AI call. Each student's notes are handled in order on one server, but several servers would need a shared queue. In my test, Gemini usually took 1 to 3 seconds per note, and some calls had to be retried. The README estimates about $16 per week for 50,000 notes, based on the tokens measured in that test.

Before changing anything, I would repeat these measurements with more notes: how long AI calls take, how often they fail, and how often the result is wrong.
