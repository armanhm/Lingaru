# Brief: more grammar questions for Lingaru

Lingaru teaches French to adults who prepare for the TCF/TEF. Its grammar library has 59 topics with 6 to 10 questions each. A new coach will give rounds of five, so each topic needs **20 in all**. You write the missing ones for the topics named in your task. You write them yourself, from your own knowledge: no AI service, no key, no website, no script that makes sentences from patterns.

The repo:
- The topics with their explanation, formula, examples and present questions: data/grammar_booster_fr.json (`categories[].topics[]`, `drills`). Read your topics whole: a question tests what the explanation teaches, and never repeats a present one or an example.
- The rules a question must pass: `validate_drill` in backend/apps/grammar/management/commands/seed_grammar_booster_fr.py.
- How a typed answer is checked: `check_typed_grammar` and `_match_typed` in backend/apps/core/grading.py, `_check` in backend/apps/grammar/views.py.

## A good question
- **One right answer only.** The check accepts exactly `correct_answer`. If a careful French speaker could type another correct form (another tense, "on" for "nous", "ne" left out, an agreement that depends on who speaks), change the sentence until only one fits: a time word, a named subject, the verb in brackets, the sex of the speaker given. For an mcq every other option must be wrong in that sentence, not only less usual.
- **Natural sentences** an adult says or reads: work, housing, health, travel, administration, news, family, culture. No textbook oddities. Made-up first names only. Spread names, subjects (je, tu, il, elle, on, nous, vous, ils, elles) and verbs; no two questions of a topic with the same verb and the same trap.
- **Vocabulary at the topic's level or below**, so that the grammar is the difficulty.
- **The topic's whole ground:** each rule, exception and trap of its explanation and its usual mistakes gets at least one question.
- **Wrong options are real mistakes** learners make, each for a reason, not nonsense. Four options, as a rule. The right one is not always the longest, nor always in the same place.
- **The explanation** says in one or two short French sentences why this answer is right here, with "tu", and for an mcq which trap the tempting option is. It names the word in the sentence that decides. It must be true as a rule; "le plus souvent" where there are exceptions.

## Form
- Kinds: about half `fill_blank` (blank written `_____`, the verb or word to use in brackets when needed), about a third `mcq`, the rest `transform` (instruction, colon, sentence) and `error_detect` where the topic suits them. Follow the present questions for each kind; look at how `error_detect` expects its answer. A `transform` only where one answer is possible, and short.
- `difficulty`: 1 easy (a third), 2 middle (half), 3 hard (the rest).
- No en-dash, no em-dash, no emoji. French quotation marks « » with a space inside, as in the file. Straight apostrophe '.
- Nothing sensitive about real people, politics, religion or illness; no brands.

## What to deliver
One file for each topic: `docs/night/questions/<slug>.json`, a JSON list of the NEW questions only, with the keys type, prompt, correct_answer, options (mcq only), explanation, difficulty. The A1 and A2 topics are there already: read two of them as a model.

Then read every question once more as a strict examiner who tries to find a second right answer, and mend or replace what fails. Every question must pass `validate_drill`, and no prompt may repeat a present one.
