# Tutor Level Implementation Plan (step 2 of the tutor design)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The French tutor speaks at the learner's level, knows what they missed lately, does not repeat the corrections under their message, and the learner can make a chat simpler or harder.

**Architecture:** `apps/assistant/level.py` holds the level of a turn and the fixed instructions; `system_prompt.py` gets three parts from it (`level`, `points`, `corrections`). The learner's choice is one column of the conversation; the page sends it with the next message, and the engine stores it with the turn.

**Tech Stack:** Django 6.1, DRF, React 19, Radix, pytest, vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-tutor-level-design.md`, Step 2. Closes issue #127.

## Global Constraints

- For learners of French only. For learners of English every prompt, answer and page stays exactly as it is.
- The automatic level is `effective_level(user)` (`apps/core/learner/difficulty.py`), not changed here. The daily session is not touched.
- A choice is a level from A1 to C2, one press is one level, it counts from the next message and belongs to its chat. A new chat starts automatic. Telegram has no control.
- No extra AI request per message.
- When the level or the points cannot be read, the learner still gets the reply (level B1, no points).
- Corrections in a free conversation or a role play: where the check runs under the message the reply does not repeat it; where nothing shows under it the reply may name one mistake; when the learner asks, everything is corrected.
- Logs hold error type names only. No em-dash and no en-dash, no emoji. French UI uses "tu". Tests never call a real AI. Never run anything with `config.settings.local`.

## Review Focus

- An agent whose stored text says "B1-B2", or a role play whose prompt names a level: the level part wins, no two levels stand side by side in our own prompts.
- The learner presses Harder at C2 or Simpler at A1: the button is off, no jump, no error.
- A choice pressed while an answer is on its way, or a send that fails and is sent again: the button shows what the next message will use, and the choice is not lost.
- The learner opens another chat, or a new one, after a choice: the button shows that chat's level.
- A learner without any answers yet: no points part, no empty heading.

---

### Task 1: The instructions: level, points, corrections

**Files:**
- Create: `backend/apps/assistant/level.py`, `backend/apps/assistant/tests/test_level.py`
- Modify: `backend/apps/assistant/system_prompt.py`, `engine.py`, `backend/services/llm/prompts.py` (French texts), `backend/apps/assistant/mentions.py:109`, `backend/services/memory/context.py`, `backend/apps/core/learner/ranking.py`
- Test: also `test_system_prompt*.py`, `test_engine.py`, `backend/services/llm/tests/`, the memory context tests

**Interfaces:**
- Produces: `missed_points(user, now) -> list[MapPoint]` in `ranking.py`: the learner's word, grammar and active trap points with `current_mistake_weight(state, now) >= CAME_BACK_MIN_WEIGHT`, heaviest first, then by key, at most 3; a point's cooldown does not matter.
- Produces in `level.py`: `automatic_level(user) -> str`; `turn_level(user, conversation) -> str` (the automatic one in this task); `level_section(level: str, *, own_text: bool) -> str`; `points_section(labels: list[str]) -> str`; `corrections_section(*, shown_under: bool) -> str`; `talks(turn) -> bool`; `own_text(turn) -> bool`.
- `run_turn`, `prepare`: `Turn` gains `checked: bool = False` (the check runs under this message). The text view passes what it now gives `store(check=...)`; `store` reads it from the turn, and its `check` parameter goes.

- [ ] **Step 1: Failing tests for the texts.** `level_section` begins with `The learner's level is B1. This goes before any other level named in these instructions.` and goes on with:

| Level | Text |
|---|---|
| A1 | `Write very short French sentences in the present tense, with everyday words. Put the English of a hard word in brackets after it. Explain a rule in English.` |
| A2 | `Write short French sentences. Use the present, the passé composé and the near future. Now and then put the English of a hard word in brackets. Explain a rule in simple French first, then in English.` |
| B1 | `Write French with the usual tenses and common linking words. Explain a hard word in simple French, not in English.` |
| B2 | `Write French with all the usual tenses, the subjunctive and some idioms. Explain only rare words.` |
| C1, C2 | `Write natural French, with nuance and the right register. Explain a word only when the learner asks.` |

With `own_text=True` the sentence `The text the learner gives you keeps its own level: only your explanations follow this one.` comes last. `points_section(["l'accord du participe passé", "depuis ou pendant"])` is `Points the learner missed lately: l'accord du participe passé; depuis ou pendant. Use them when the subject allows. Do not say that you do, and do not turn the chat into a quiz.`; an empty list gives `""`. `corrections_section(shown_under=True)` is `The app checks the learner's message and shows the corrections under it. Do not repeat them: answer what the learner said. Explain a mistake, in one sentence, only when it hides the meaning or is one of the points above. When the learner asks to be corrected, correct everything.`; with `False` it is `Nothing else corrects this message. You may name one mistake, the one that matters most, in one sentence. When the learner asks to be corrected, correct everything.`

- [ ] **Step 2: Failing tests for who gets which part** (French learner):

| Turn | level | points | corrections |
|---|---|---|---|
| conversation or `roleplay_*`, typed, checked | yes | yes | shown under |
| the same by voice, in Telegram, unchecked, or a picture in a role play | yes | yes | nothing under |
| a picture in mode `conversation` | yes | no | no |
| `grammar_explanation`, any @-mention but `translate` and `correct` | yes | no | no |
| `grammar_correction`, @correct, @translate | yes, own text | no | no |
| an agent | yes, own text for mode `grammar_correction` and slug `translation-lab` | no | no |
| Telegram `/agents` (`knows_learner=False`) | yes, as an agent | no | no |

`talks(turn)` is true for the first two rows. `PART_ORDER`: `level`, `points`, `corrections` come after `picture` and before `block_instruction`. A learner of English gets none of the three, and their composed prompts are equal to the ones before this task (hold a few as fixed texts). `effective_level` raising gives B1; `missed_points` raising gives no points.

- [ ] **Step 3: Failing tests for the old texts.** No French prompt in `SYSTEM_PROMPTS["fr"]` for conversation, `grammar_explanation`, `image_query` and the role plays matches `[ABC][12]`, nor tells the tutor to correct (`gently correct`, `correct major errors`); nor does the French @grammar instruction name a level. The learner context of a French learner has no `Recent mistakes` line; for English it stays.
- [ ] **Step 4: Run them, see them fail.**
- [ ] **Step 5: Implement.** In the French prompts take out only the words about level, difficulty of words and correcting; the rest stays word for word. `missed_points` shares the state query of `_recurring` where that is simple.
- [ ] **Step 6: Run the files: all pass.** Ruff clean.
- [ ] **Step 7: Commit** `feat(assistant): the tutor speaks at the learner's level and knows what they missed`

---

### Task 2: The learner's choice for a chat

**Files:**
- Modify: `backend/apps/assistant/models.py` + one migration, `serializers.py`, `views.py`, `urls.py`, `engine.py`, `level.py`, the data export if it lists the fields of a conversation
- Test: `backend/apps/assistant/tests/test_level.py`, `test_views.py`, `test_conversation_pages.py`, `backend/tests/test_smoke_mock.py`

**Interfaces:**
- Consumes: `turn_level`, `automatic_level` (Task 1).
- Produces: `Conversation.level: CharField(max_length=2, blank=True, default="", choices=A1..C2)`; `Turn.level: str | None = None` (None: no news; `""`: back to automatic; a level: the choice). `GET /api/assistant/level/` answers `{"automatic": "B1"}`. The conversation's detail and the answers of chat, voice and picture gain `level` (the choice of the chat, `""` when automatic). The three requests take an optional `level` (`""`, `A1` ... `C2`, null = not sent).

- [ ] **Step 1: Failing tests:** a message with `level: "A2"` is answered at A2 and the chat keeps A2 for the next one without `level`, also by voice and with a picture; `level: ""` goes back to the automatic one; a reply that fails keeps the old choice; an unknown level is a 400; a new chat keeps the choice sent with its first message; a repeated `send_key` answers with the chat's level; for an agent's chat and a learner of English `level` is ignored; another learner's chat stays a 404; `GET level/` follows `level_offset` and needs a login.
- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.** The choice is written in `store`, in the turn's transaction. `turn_level` is `turn.level`, else the conversation's, else the automatic one.
- [ ] **Step 4: Run the files, `makemigrations --check`, ruff: clean.**
- [ ] **Step 5: Commit** `feat(assistant): a chat keeps the level its learner chose`

---

### Task 3: The button, and the docs

**Files:**
- Create: `frontend/src/pages/assistant/LevelButton.jsx`, `useChatLevel.js`, `frontend/src/pages/__tests__/Assistant.level.test.jsx`
- Modify: `frontend/src/pages/Assistant.jsx`, `AssistantBar.jsx`, `useSending.js`, `frontend/src/api/assistant.js`, both locale files, the UI kit's Ask fixtures, `docs/wiki/AI-Assistant.md`, `docs/specs/assistant.md`, `docs/wiki/Agents.md`
- Test: also the existing Assistant tests and `assistant.sendKey.test.jsx`

**Interfaces:**
- Consumes: Task 2's address and fields.
- Produces: `useChatLevel({ enabled }) -> { shown, chosen, toSend, simpler, harder, automatic, opened(level), answered(level) }`.

- [ ] **Step 1: Failing tests.** For a learner of French the bar shows a button `Level B1` (accessible name `Level B1, change`; French `Niveau B1`, `Niveau B1, changer`) in place of the scene's chip. It opens a small panel, built as the notes' popover beside it (Radix dialog hanging from its button, Escape and a press outside close it, focus comes back):

| | English | French |
|---|---|---|
| Title | `Claire speaks at B1` | `Claire parle au niveau B1` |
| Automatic | `Follows your daily sessions` | `Suit tes séances du jour` |
| Chosen | `Your choice for this chat` | `Ton choix pour cette conversation` |
| Buttons | `Simpler`, `Harder` | `Plus simple`, `Plus difficile` |
| Back | `Back to automatic` | `Revenir à l'automatique` |
| Note | `It counts from your next message.` | `Cela compte dès ton prochain message.` |

The panel stays open after a press and the new level is read out (`role="status"`). `Simpler` is off at A1, `Harder` at C2 (aria-disabled, focus stays). "Back to automatic" is there only when a level is chosen. A message, a voice message and a picture carry `level` only when the learner changed it since the chat's last answer; the level is not part of the send's identity. An answer whose `level` is the one sent settles it; a failed send keeps it to be sent again. Opening a chat shows its choice, a new chat the automatic level. When `GET level/` fails there is no button and the chat works. Learners of English see no button, and a role play keeps its chip for them.
- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.** On a phone the button shows the level alone (`B1`), at least 44 px, and the bar stays one row at 320 px. No new colour: the bar's glass button.
- [ ] **Step 4: Docs:** how the level is found, what each level means, who gets which part, the choice and its fields.
- [ ] **Step 5: Run the Assistant tests, the kit's Ask test and eslint: clean.**
- [ ] **Step 6: Commit** `feat(assistant): simpler or harder, a level button in the chat`

---

### After the tasks (controller)

The same six learner messages are answered at A2, B1 and C1 by the real models on a throwaway database, and the owner reads them side by side, with pictures of the button on a computer and a phone. Merged only after the owner's yes.
