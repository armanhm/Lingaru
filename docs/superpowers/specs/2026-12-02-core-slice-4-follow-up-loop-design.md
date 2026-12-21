# Lingaru core, slice 4: the follow-up loop

Date: 2026-12-02 · Status: draft for the owner · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 3, 5.6, 6, 8) · AI layer: `docs/superpowers/specs/2026-12-02-ai-pool-smart-triage-design.md`

## 1. Intent

Inside a Today session or a review, a learner can ask about what is in front of them: "why is it *la* here?", "explain this word", "give me three more like this". The AI answers after looking things up with a few tools, and shows the steps it took. This is where the real agents of project 3 start, so the loop is a real tool-calling loop, not a single prompt.

The core's goal stays the same: fewer repeated mistakes. A follow-up helps by explaining the point a learner is stuck on, with their own past mistakes in view, and by giving more practice on that point that counts like any other practice.

**What the owner decided (2026-12-02):**
- Follow-ups are tied to the session: to one question, or to the session's text. The Assistant stays the place for general questions.
- A real loop with tool calls (not one call with gathered context).
- Built on the providers' own tool calling (approach A below).
- Asking about a question before answering it gives a hint, never the answer, and that answer is then marked "with help" so it counts less (options 2 and 3 together).
- The thread unfolds on the sheet, right under the question it is about (mockup A).

## 2. Goals, non-goals, anti-goals

**Goals**
- From any question in a Today session or a review, and from the session's text, a learner can ask a short question and get a useful answer in their own language, with French examples.
- The AI can use five tools: the dictionary, the conjugator, the map, this learner's mistakes, and the session's text.
- The learner sees each step as it happens, then the answer.
- "Three more like this" gives practice questions on the same points; answering them counts as practice.
- Before answering a question, the learner gets a hint; their answer then counts as "with help".
- A thread stays with its session, so it is still there when the learner comes back.

**Non-goals (later)**
- A general "ask anything" box on Today (the Assistant covers that).
- Follow-ups on the 18 practice pages (project 2) or in the Telegram bot.
- Voice questions and spoken answers.
- Gemma models in the loop, until their tool calling is confirmed.
- Asking changing the learner model. Only answers do.

**Anti-goals**
- A hint that gives the answer away, counted as if the learner knew it.
- A follow-up that blocks or breaks the session: if the AI is busy or out of requests, the panel says so and the session works as before.
- A loop that runs away: unbounded steps, calls or time.
- One learner using up the day's shared AI requests.
- Prompt or reply text in logs or in the AI call log.

## 3. Approaches

**Where follow-ups live (owner picked: tied to the session)**

| | What | Trade-off |
|---|---|---|
| **Tied to the session (chosen)** | An "Ask" link on each question and on the text | Sharper answers with the question and its points in view; a natural home for "three more like this". |
| A general box on Today | Ask anything | Overlaps the Assistant; weaker answers without an anchor. |

**How the loop is built (owner picked A)**

| | What | Trade-off |
|---|---|---|
| **A. Providers' own tool calling (chosen)** | Gemini function calling and the OpenAI-style `tools` that Groq uses | Most reliable on these models; the base for project 3. Two provider formats to translate. |
| B. Our own text format | The AI writes a JSON block asking for a tool; we parse it | Works on every model including Gemma, no AI-layer change; small models get the format wrong more often, and each failed step costs a free request. |
| C. An agent library | Pydantic AI, LangGraph and similar | Ruled out in the umbrella design: a large dependency for four tools. |

**Asking before answering (owner picked 2 with 3's marking)**

| Option | Trade-off |
|---|---|
| 1. Only after answering | No help when stuck. |
| **2. A hint before answering (chosen)** | Helpful; a small model may still give too much away. |
| **3. Mark the answer "with help" (chosen, with 2)** | Keeps the learner model honest if a hint gives too much. |

**Where the thread is shown (owner picked A)**

| Option | Trade-off |
|---|---|
| **A. On the sheet, under the question (chosen)** | Same at 320 px; the question stays in view. |
| B. A drawer from the right | Sheet does not move; one drawer for the whole session. |
| C. In the margin as a teacher's note | Uses the empty right side; falls back to A on narrow screens. |

## 4. What the learner sees

On every question of a Today session or a review there is a small pen-line "Ask" link. The session's text has one too. Tapping it opens a short input under the question. The mockup the owner picked:

```
3. Complete: Je traverse ___ jardin du Luxembourg.
   [la] [le] [les]
   +-----------------------------------------------------------+
   | Hint: you have not answered yet, so no answer is given.   |
   | This question will count as answered with help.            |
   | "Why not la here?"                                         |
   |  v Looked up "jardin" in the dictionary                    |
   |  v Checked your mistakes on articles: 3 this week          |
   |  v Read the sentence in today's text                       |
   | Look at the noun, not at what it means. Jardin is a        |
   | masculine noun, and words ending in -in usually are.       |
   | Which article goes with a masculine noun?                  |
   | 7 of 10 questions left today          Three more like this |
   | [Ask something else about this question]  [Ask]            |
   +-----------------------------------------------------------+
```

- **Steps** appear one by one while the AI works, each with a short plain line ("Looked up *jardin* in the dictionary"). Finished steps get a tick; the current one a quiet circle. The light "showing the work" motion from slice 3b is reused.
- **The answer** is prose in the learner's language with French examples, plus cards from the Assistant's existing set where they help: vocabulary, conjugation table, quiz.
- **"Three more like this"** asks the same loop for three practice questions on the question's points. They appear as quiz cards in the thread and are answered in place.
- **Hint notice.** When the question is not answered yet, a warning-coloured line says a hint will be given and the answer will count as "with help". After answering, the notice is gone and the answer may explain fully.
- **A thread** can hold several questions and answers on the same question. Earlier threads on a question show collapsed ("2 questions asked") under it when the session is opened again.
- **Limits.** The line "7 of 10 questions left today" is always visible. At 0 the input is replaced by "No questions left today. The Assistant is open for anything else." with a link.
- **Failure.** If the AI fails or times out: "Could not answer right now. Try again in a minute." The question is not counted against the day's limit.
- **Look.** Cahier sheet styles only: no ruled or grid lines, no emoji, pen-line icons, no em-dashes in copy. Light and dark themes, 320 px and up, keyboard and screen-reader friendly (steps are announced politely, not one by one).

## 5. How it works

### 5.1 Tool calling in the AI layer

- A new pool job, **`tools`**, with its own model list: `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `groq-gpt-oss-120b` (the owner can override it like any job list). *(My call: the Flash models keep their small daily allowance for writing jobs.)*
- `ModelSpec` gains `tools: bool` (default False). The models in the list above are True; Gemma stays False. The pool skips a model without `tools` for this job, like it skips a model without images for `vision`.
- A new pool method, `generate_with_tools(messages, system_prompt, tools)`, returns either a list of tool calls or a final text. It goes through the same triage, counting, parking, call log and em-dash cleaning as `generate`.
- **A neutral format** for the conversation, defined in `services/llm`: user and assistant text turns, an assistant turn with tool calls (each with an id, a name and JSON arguments), and tool-result turns. Each provider translates it: Gemini into `function_call` / `function_response` parts, the OpenAI-compatible provider into `tool_calls` and `role: "tool"` messages. Because the format is neutral, each step of one loop may go to a different model.
- Tools are described once, in the neutral format (name, description, JSON schema of arguments), and translated per provider.
- **Provider data on tool-call turns.** Gemini 3 models expect the "thought signature" they returned with a function call to be sent back on later turns, and reject the request (HTTP 400) without it. The neutral tool-call turn therefore carries opaque per-provider data, which the provider that produced it reads back. When a step goes to a different provider than the one that made an earlier tool call, that provider gets the earlier calls and results in a form it accepts (for Gemini, the documented placeholder signature, or the call and result folded into plain text). The plan pins this with a recorded-shape test early. *(Found by the builder check.)*

### 5.2 The loop

One follow-up is one run of a small loop, in `apps/core/followups/`:

1. Build the system prompt: who the learner is (level, interface language), the question or text the follow-up is anchored to, whether hint mode is on, the reply format (prose plus an optional `blocks` fence, as the Assistant uses), and the house rules (no em-dash).
2. Call `generate_with_tools`. If it returns tool calls, run them (up to 2 per step), add their results, write a step line for each, and call again.
3. Stop when the model returns final text, or at the limits: **4 tool steps, 6 AI calls, 60 seconds** per follow-up. At the limit the model is called once more with tools disabled and told to answer with what it has.
4. Validate the final reply: the prose is cleaned, the blocks are checked with the Assistant's block validators (`apps/assistant/blocks.py`), invalid blocks are dropped. A reply with no prose and no valid block counts as bad output (the pool's `check`), so the pool tries the next model.

The loop runs as a Celery task; the page polls once a second for new steps and the answer. *(My call: polling shows steps as they happen and avoids the server's 30-second request timeout.)* Locally Celery runs eagerly, so the request simply returns when the answer is ready; the steps then appear at once.

Priority is **live** (a learner is waiting) with **`in_request=False`** (it runs in a task), so each call gets the background per-call timeout, bounded by the loop's 60 seconds.

### 5.3 The tools

| Tool | Arguments | Returns | Notes |
|---|---|---|---|
| `dictionary` | `word` | The saved dictionary entry: lemma, part of speech, gender, meanings, examples | Reads the dictionary cache first. On a miss it runs the same lookup as the Dictionary page (the `light` job), which also saves it for everyone. |
| `conjugate` | `verb`, optional `tense` | The saved conjugation table, or the requested tense | Same cache-then-lookup as the Conjugator page. |
| `map_point` | `key` or `word` | The map point: kind, labels, level, and for grammar points the topic's short explanation | No AI. Only points that exist; unknown keys return "not found". |
| `my_mistakes` | optional `key` | This learner's last 10 wrong answers on the anchor's points (or on `key`): prompt, their answer, the expected answer, date; plus counts this week and in total | No AI. Only the asking learner's data. |
| `session_text` | none | The session's adapted text (and weather lines) for Today; for a review, the anchored question's own prompt | No AI. |

Tools never write anything except the dictionary cache. Each tool result is cut to a fixed size before it goes back to the model. *(My call: 2,000 characters.)*

### 5.4 Anchors and hint mode

- A follow-up is anchored to a **question** (session kind, session id, item index) or to the **text** (session kind, session id, no item).
- **Hint mode** is on when the anchor is a question the learner has not answered yet. The system prompt then forbids giving the answer or the correct option and asks for a nudge. When the learner later answers that question, the answer is marked **with help**.
- When the anchor is the text, the prompt forbids answering the session's unanswered questions. Nothing is marked. *(My call: a text follow-up cannot be tied to one question.)*
- **The tools keep Today's rule for open questions** (Ruling 11 in `apps/core/serializers.py`: the page never shows the English of a word an open question asks about) *(my call)*. While such a question is unanswered, `session_text` leaves out the English of those words, and `dictionary` declines them with "This word is asked in one of today's questions; answer it first." Once the question is answered, the tools work normally.
- **A thread remembers its last turns** *(my call)*. A new question on the same anchor includes the last 3 questions and answer texts of that anchor's thread (each answer cut to 600 characters), so "simpler please" works. Earlier hint-mode turns stay in the history, but once the question is answered, hint mode is off for the new turn and the AI may explain fully.

### 5.5 "With help" in the record and the learner model

- `Attempt` gains `helped: bool` (default False). The Today and review answer endpoints set it when a follow-up in hint mode exists on that question before the answer.
- The learner model: a **wrong** answer with help counts as wrong, as usual. A **right** answer with help is recorded but is not evidence the learner knows the point, and the point should come back soon. Exactly, for each of the answer's points *(my call)*:
  - `attempts` and `last_practised_at` go up; `correct` does not;
  - `strength`, `mistake_weight` and the SM-2 fields (`repetitions`, `ease`, `interval_days`) stay as they are;
  - `due_at` becomes `min(due_at, answer time + 1 day)`, so review brings the point back the next day;
  - a point with no state row yet gets one, with those values and `due_at` one day after the answer.
- `rebuild_learner_state` replays the same rule, so a rebuild gives the same state.
- **The session's score and the difficulty signal** *(my call)*: `answers[item]` records `helped`. The summary shows helped answers apart ("7 of 8 right, 1 with help"). For the level signal (`session_signal`), a right answer with help does not count as right, so a session got through on hints never raises the learner's level. `correct_since_last_mistake` on the mistakes page does not count it either.

### 5.6 "Three more like this"

- It is a follow-up with a fixed request: three practice questions on the anchor question's points, at the learner's level, as quiz blocks (multiple choice, one correct option, French).
- Each generated question gets a stable ref (`followup:<id>:<n>`). Answering one calls a small endpoint that records an attempt with source `core_followup`, tagged to the anchor's points, and updates the learner model normally.
- In hint mode, "three more" questions must not repeat the anchor question; the check drops any that do.

### 5.7 Data

- **`FollowUp`** (`core_followups`): user, session kind (`daily` / `review`), session id, item index (null for the text), the learner's question (up to 300 characters), kind (`ask` / `more`), hint mode, status (`pending`, `running`, `done`, `failed`), steps (JSON list of short lines), answer prose, answer blocks (JSON), number of AI calls, created and finished times.
- Follow-ups are deleted with their session, and after 30 days at the latest. *(My call: the same window as the AI call log.)*
- The learner's question and the answer are stored only here, readable only by that learner. They never go into logs or the AI call log.

### 5.8 Limits and fairness

- **10 follow-ups per learner per session day** (the day starts at 03:00 local, as for sessions). "Three more like this" counts as one. A failed follow-up does not count.
- **One running follow-up per learner** at a time; a second request while one runs is refused with a clear message.
- Background work keeps its 30 percent reserve; follow-ups are live and use the live share.
- Worst case for about 20 learners: 20 x 10 x 6 = 1,200 calls a day, more than the two Flash Lite models' 1,000. In practice most follow-ups take 2 or 3 calls, and Groq is third in the list. The staff page shows the `tools` job's use, so the limit can be tuned. *(My call.)*

### 5.9 API

- `POST /api/core/followups/` with the anchor, the question (or `kind: "more"`): starts a follow-up, returns its id and the remaining count. 429 with a clear message when the day's limit is reached or one is already running.
- `GET /api/core/followups/<id>/`: status, steps, answer, blocks. Only the owner of the follow-up.
- `GET /api/core/followups/?session_kind=&session_id=`: the threads of one session, for reopening.
- `POST /api/core/followups/<id>/answer/` with the generated question's number and the answer: records the attempt and returns right or wrong.

## 6. Constraints

- Stack and house rules as in the umbrella design: Django 6 + DRF, Celery, React 19 + Vite + Tailwind 4, the Cahier kit; Conventional Commits; no em-dash and no default emoji anywhere in the app, data or docs.
- **Tests never call a real AI.** Tool-calling providers are tested against recorded-shape fakes; the loop is tested with a scripted fake pool.
- The repo is public: no prompt or reply text in logs; follow-up text lives only in the learner's own rows.
- Only French learners (`target_language == "fr"`) have core sessions, so only they see "Ask".
- Show the owner the running app on localhost before merging.

## 7. What is left to the builder

- The exact wording of the system prompt and the step lines, within the rules above.
- How the neutral message format is shaped in code, and how each provider translates it, within 5.1.
- The polling interval and back-off on the page, within "about once a second".
- Component structure on the frontend, reusing the Assistant's block renderers.
