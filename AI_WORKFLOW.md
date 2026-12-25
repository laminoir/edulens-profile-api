# How I used AI

<!--
BEFORE SUBMITTING: replace every [YOUR WORDS: ...] and delete this comment.
The prompts and events below are real. The opinions have to be yours: the brief
asks for your own voice, and an interviewer will ask about this file.
-->

## 1. Why did I use AI?

I used Claude (in Claude Code) to break down the brief, compare designs, write the code and tests, and draft the README. I chose TypeScript and SQLite.

[YOUR WORDS: 3-5 sentences. Why did you hand over these parts? Which decisions did you make or change yourself after reading the code? Name only ones you really made.]

## 2. How did I use AI to think through the problem?

### Example 1: finding problems before choosing solutions

My prompt:

> Do not jump to solutions yet. Identify the most important problems, explain why they matter, and distinguish facts from assumptions.

Claude had earlier proposed saving nothing when the AI output was broken. Going back over the problems showed that this would throw away what the student wrote. The API now saves the note first, and sending it again retries it.

[YOUR WORDS: 1-2 sentences. Do you agree with this choice? What is its downside?]

### Example 2: challenging the plan

My prompt:

> Challenge every solution you have proposed.

This exposed a gap in the exact case the brief mentions. The plan had no rule for "I changed my mind, I want design" when a student has several goals. Now the old goal is replaced only if there is exactly one. Otherwise all are kept and the response includes a warning.

[YOUR WORDS: 1-2 sentences. Would you have chosen this rule? What would you say to someone who prefers "newest goal wins"?]

### A mistake in the AI's code

The first version of the extractor read "I stopped using Python" as a *new* Python skill, because it saw the word "using". All three tests still passed. Claude found this while trying extra sentences and fixed it by ignoring clauses that contain "stopped".

[YOUR WORDS: the brief asks for a mistake YOU caught and fixed. Run the API, try your own notes, and describe one you found, including the prompt or code change you used.]

## 3. How would I go forward from here?

[YOUR WORDS: 2-3 short paragraphs. The README section "Next steps" has the calculations. Say which problem you would tackle first and why, and what you would measure before changing anything.]
