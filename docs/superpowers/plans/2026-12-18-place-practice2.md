# Place project Practice 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the last Practice pages onto their page patterns and onto the sky: the six mini-games and Exam exercise (Exercise), the Mini-games hub, Exam prep and Exam section (Library), losing no behaviour, and fold in issue #107 (one mini-game hook, a game shell and shared text, media and time helpers).

**Architecture:** The six games share one round shape, so they share one hook, `useMiniGame` (phase, items, one answer per item, finish and score, Again in place, late results dropped), one shell, `GameShell` (the Exercise bar, card and states), one end, `GameResults` (on `ExerciseEnd`), and one countdown, `useCountdown`; each game keeps only its own board. Pure round logic lives in `src/lib/games.js` and the shared helpers in `src/lib/text.js` and `src/lib/media.js`, used by the pages and by the chat's inline game widgets. The exam pages keep their calls and their session hand-off through `sessionStorage`; their markup moves into the Library and Exercise pieces. Three patterns gain one optional prop each (`ExerciseEnd` `summary`, `AnswerButtons` `busy`, `Tile` `lang`). When the last page leaves the padded column group, the group and `ColumnPage` go.

**Tech Stack:** React 19, React Router 7, Vite 8, Tailwind 4, i18next, Vitest + Testing Library, `node --test` for `src/lib`, Playwright (already a dev dependency, used only for kit screenshots).

**Spec:** `docs/superpowers/specs/2026-12-18-place-projects-design.md` (section 4, row "Practice 2" and the Practice note; sections 3 and 8 bind every task). The pattern rules: `docs/specs/design-system.md`, "Page patterns". The model plan: `docs/superpowers/plans/2026-12-18-place-practice1.md`. The pages to copy from: `frontend/src/pages/ConjugationDrill.jsx`, `Quiz.jsx`, `GrammarDrill.jsx` (Exercise), `GrammarHub.jsx`, `GrammarLibrary.jsx`, `Agents.jsx` (Library).

**Issues.** This plan covers issue #107 (all of it except the inline widgets drawing the pages' round boards, see Owner question 4), and these items of two other issues, so the pull request says "Part of #107", "Part of #110", "Part of #113":
- #110: `SpeedRound` sends a stale score when its timer runs out (the interval's closure reads the starting `score`), and `SpeedRound` and `WordScramble` run timer side effects inside `setTimeLeft` updaters (they run twice under StrictMode). Task 3 (`useCountdown`), Task 5 and Task 6.
- #113: `WordScramble`'s letter tiles, answer slots and buttons have `tabIndex={-1}`, so a keyboard cannot reach them. Task 5. The low-contrast `text-surface-400/300` captions on the ten pages go with their old markup.

All paths below are relative to the worktree `/Users/arman/PycharmProjects/Lingaru/.claude/worktrees/p2` (branch `place/practice2`, from main `75c51f7`). Every command runs in `frontend/` unless it says otherwise. `frontend/node_modules` is a symlink: keep it, never reinstall over it. Do not push. Do not start dev servers except the kit for screenshots (`BROWSER=none`).

## Owner questions

The owner approved all five recommendations on 2026-12-19; the plan is written with them.

1. **Game timers.** Word scramble (30 s per word), Speed round (45 s per game, after a 3, 2, 1 count-in) and Match pairs (a 3 s look at the cards, then a running clock) keep their timers, their lengths and the Settings that change them. *Recommendation:* keep all of them as they are; show the time as a quiet text count ("23 s left") with a thin bar in the card instead of the coloured ring, announce "10 seconds left" once to screen readers, and do not pause when the tab is hidden (as today). The Settings already let a learner lengthen each timer, which is what WCAG 2.2.1 asks of a timed game.
2. **The games' own looks.** Today each game has its own gradients, colours and headlines ("Perfect memory!"). *Recommendation:* all six sit in the same glass Exercise card with the same bar and end, and each keeps its board and its mechanic: letter tiles (Word scramble), flip cards (Match pairs, the flip turns off under reduced motion), the swipe card (Gender snap), the blanks (Missing letter), the big listen button (Listening). Dropped: the pink and blue gender colours (the words "la, feminine" and "le, masculine" carry it), the gradients, the headlines, confetti and the per-word "+2 XP" promise (the real XP comes from the server at the end and shows there).
3. **Exam timing.** The spec says "Exam exercise keeps ... its timer", but today's page has none: the API only sets a time limit for "mock" sessions, and the app only starts "practice" sessions. *Recommendation:* no timer in this project (a new feature is a non-goal); the PR says the spec's line describes a timer that does not exist; a mock exam with a timer is a later feature.
4. **#107 and the chat's inline games.** #107 asks that the inline widgets (`components/blocks/inline/`, in the chat) reuse the games' round components. Those widgets sit in chat bubbles with the chat's own card (`InlineRoundWidget`), hard-coded French and the old look. *Recommendation:* in this project they reuse the shared helpers and the pure round logic (`lib/text.js`, `lib/media.js`, `lib/games.js`), so there is one shuffle, one accent fold, one media URL and one rule per game; drawing the pages' boards inside the chat waits for the chat widgets' own redesign. The PR says "Part of #107" and the issue keeps that one item.
5. **Missing letter on a phone.** Today the blanks are buttons that only listen to a physical keyboard, so a phone cannot type a letter at all. *Recommendation:* each blank becomes a one-letter text field (the phone's keyboard opens, Tab and screen readers reach each blank), typing moves to the next blank and Backspace in an empty blank goes back, as the physical keyboard does today.

## Global Constraints

From the spec, section 8 (verbatim):

- House rules: no em-dash (U+2014), no emoji (drawn icons only), no ruled or grid backgrounds, made-up names in examples and tests, French UI with "tu", never log learner text, tests never call real AI, speech, weather or forecast APIs, the repo is public (no exploitable findings in public text).
- WCAG AA on glass, on the reading sheet and on the sky, at every phase and weather; new tokens join the contrast gate; 320 px works; visible focus; reduced motion respected.
- Layout rules from the polish rounds: tiles side by side share one height; list items keep a gap and hover differs from chosen; nothing on `main` or its ancestors creates a containing block for fixed overlays.
- No new dependencies. Migrations are additive and reversible where the data allows; the controller runs them on the live database only after a backup and the owner's word.

From the spec, section 3, the shared-file rules (verbatim):

- **Routes** (`App.jsx`): a project changes only its own pages' route lines (the `Surface` wrapper).
- **Translations** (`locales/en.json`, `fr.json`): new keys go under the page's own namespace; a project does not rename or move another namespace's keys. Before a branch merges it takes main in (a merge, never a force push) and resolves any conflict by keeping both sides.
- **Patterns** (`components/patterns/`): a project may extend a pattern only by adding an optional prop that leaves every existing use unchanged, and says so in its pull request. The Read project owns the reading pattern's word card change (section 5), the Ask project owns the chat pattern's correction footer (section 6).
- **The UI kit**: each project adds its own frames and fixtures in its own files; the frame list is merged by keeping both sides.

From the spec, section 4, and what the four earlier place projects learned (apply to every task):

- Each page keeps its state, data calls, handlers and keys; its markup moves into the pattern's pieces. No backend change. Existing tests keep their meaning; every changed test selector is listed in its task and, at the end, in the PR text (Task 10 collects them).
- Loading, empty and error states are `PageState` (`components/patterns`); a page that can load again passes `onRetry` and keeps `useRetryFocus` (Library) or focuses its card (Exercise).
- **One answer per item, however fast keys come.** A held key, a double click, Enter and a click in the same tick: one result is recorded and one request sent. The guard is a ref checked in the handler, never only a state flag.
- **Late results after leaving are dropped.** A request, a timer or a poll that settles after the page unmounted (or after Again began a new round) sets no state, shows no toast and never navigates. Use a generation or mounted ref.
- **Again starts a new round in place**: `ExerciseEnd`'s Again calls the page's `onAgain`, which asks for new items without a reload (`window.location.reload` disappears from these pages).
- **A focused button that becomes busy** (Start, Submit, Listen while playing, an answer while its result shows in a fast game) uses `aria-disabled="true"` and a guard in its handler, not `disabled`, so focus stays on it.
- **Focus in an exercise:** after a step that removes the control that had focus (an answer, a Next, the end, a Retry, Again), the page calls `focusExerciseCard()`, never on first load; a step that shows a new text field lets that field take focus instead (`autoFocus`). Keys go through `useExerciseKeys`; the bar owns Escape, `AnswerButtons` own the digits, the page owns the rest.
- **Audio, the microphone and timers stop on unmount**, and on every move to the next item.
- **Tiles side by side share one height** (`TileGrid` does it; any other grid of glass panels side by side gets `auto-rows-fr` from the breakpoint where they sit side by side, each panel `h-full`); a phone's single column keeps each panel's natural height.
- Text straight on the sky uses `fg` and `link-sky` only; muted tokens and `text-err` only on glass. Focus rings on glass and the sky are `GLASS_FOCUS`. The verdict of an answer is a word and an icon, never only a colour.
- Every visible string goes through `t()`; English and French keep identical keys; French says "tu". New keys: `miniGames.*` (the hub, the shared game strings and one sub-namespace per game: `wordScramble`, `matchPairs`, `genderSnap`, `speedRound`, `missingLetter`, `listening`) and `examPrep.*` (`hub`, `section`, `exercise`, `sections.<CO|CE|EE|EO>`). Reuse `common.*` and `exercise.*` where the words already exist (`common.retry`, `common.comingSoonForEnglish`, `exercise.feedback.*`, `exercise.end.*`). French words learned stay in French in both UIs, with `lang="fr"`.
- No em-dash (U+2014) and no en-dash (U+2013) in any new or changed line, copy, comment or test. This project also removes the existing en dashes in the files it owns or touches (Task 10). Check before each commit: `perl -CSD -ne 'print "$ARGV:$.:$_" if /[\x{2013}\x{2014}]/; close ARGV if eof' <changed files>` prints nothing.
- `cx` does not merge Tailwind classes: never pass a class to a pattern piece that fights one it has; wrap the content in an inner element instead.
- The kit: this project's frames are in `frontend/src/kit/places/practice2.js` (`PRACTICE2_SCREENS`, ids prefixed `practice2-`), joined into `PLACE_SCREENS` in `kit/kitState.js`; its fixtures in `frontend/src/kit/fixtures/practice2.js` (`practice2Routes`), placed in `ROUTES` with the other place projects' answers (before `userRoutes`). Each frame has a name under `kit.screens.<id>` in both locales. All fixture data is made up.
- Tests run with two workers: `npx vitest run --maxWorkers=2 <paths>`; the whole suite `npm test -- --maxWorkers=2`.
- Commit messages are Conventional Commits and end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

The full gate, run where a task says "the full gate" (in `frontend/`): `npm test -- --maxWorkers=2`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`. Each must exit 0.

## Review Focus

1. **Keys faster than the game.** In Speed round and Gender snap a learner hammers an arrow, holds a key or clicks while the result shows; in Word scramble the last letter is typed the moment the timer hits zero. Each item must get exactly one result and the score sent must be the real one. Pinned by Task 3's `useMiniGame` "one answer per item" test, Task 6's "one answer however fast keys come" (both games) and "time running out sends the real score", Task 5's "time running out counts once, even in StrictMode".
2. **Leaving mid-game or mid-grading.** Escape during a timed word, during the listening clip, while an exam answer is being graded or while the microphone records: the timer stops, the sound stops, the microphone turns off, the grading poll stops, and nothing (no toast, no navigation) happens later. Pinned by the "leaving ..." tests in Tasks 5 to 9 (each asserts something that fails without the cleanup: no timer left, `vi.getTimerCount()` 0, the sound paused, the poll's signal aborted, nothing stored), and Task 3's "a first load that settles after Again changes nothing" and "a score that fails after leaving shows nothing".
3. **Again.** Again on any game or exam starts a fresh round in place, with new items, focus on the new card, no reload and no stale timer from the last round. Pinned by each page's "Again starts a new round in place" test.
4. **A keyboard and a phone can play every game.** Letter tiles, flip cards and the blanks are reachable by Tab and work with Enter; a phone can type into Missing letter. Pinned by Task 5's "#113" and "a phone can type" tests and Task 7's "the cards are buttons in the tab order".
5. **Long French at 320 px.** A long word's letter tiles (13 letters), a long English meaning on a match card, an exam passage and its options wrap inside the card and nothing scrolls sideways. Pinned by each kit task's 320 px screenshots and the "wraps its tiles" class assertion in Task 5.

---

## Shared tooling (written in Task 4, used by Tasks 4 to 10)

**The screenshot script.** Task 4 writes it once, outside the repo, at `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice2-shoot.mjs`: the Practice 1 script (`docs/superpowers/plans/2026-12-18-place-practice1.md`, "Shared tooling") with `OUT` set to `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice2-shots` and two changes: the import line reads `import { mkdirSync, readFileSync } from "node:fs";`, and the session is read once (`const session = readFileSync("src/kit/fixtures/examSession.json", "utf8");`) and seeded on every page the script opens: right after each `browser.newPage(...)` (the script opens one page per viewport), `await page.addInitScript((s) => sessionStorage.setItem("exam_session_41", s), session)`. So the exam exercise can be shot at `/exam-prep/CE/41` at all three widths (the board itself has no frame for it, since it reads `sessionStorage`).

**Taking shots.** Start the kit in the background: `BROWSER=none npx vite --config vite.kit.config.mjs --port 5192 --strictPort` (another free port if taken; never 5181, the owner's). Run `node /private/tmp/claude-501/s/949500280503/scratchpad/pl-practice2-shoot.mjs 5192 <id>=<route> ...`. Stop the kit server you started, by its process id. Open every new shot and check: the page sits on the sky with no page sheet; an exercise shows its bar and no header or glass menu; text is legible by day and at night; at 320 px nothing is cut off and nothing scrolls sideways; no emoji.

---

### Task 1: One shuffle, one accent fold, one media URL, one relative time

**Files:**
- Create: `frontend/src/lib/text.js`, `frontend/src/lib/text.test.js`, `frontend/src/lib/media.js`, `frontend/src/lib/media.test.js`
- Modify (replace their local copies, behaviour unchanged): `frontend/src/components/AudioPlayButton.jsx`, `frontend/src/components/quiz/ListenChooseQuestion.jsx`, `frontend/src/utils/quizEnhancer.js`, `frontend/src/pages/Dictation.jsx`, `frontend/src/pages/GrammarDrill.jsx`, `frontend/src/pages/ExamExercise.jsx` (only its `resolveAudioUrl` and `API_BASE_URL`; Task 9 rewrites the rest), `frontend/src/components/blocks/inline/{DictationInline,ListeningChallengeInline,WordScrambleInline,MissingLetterInline,MatchPairsInline,SpeedRoundInline}.jsx`
- Modify: `frontend/src/pages/Settings.jsx` (its local `formatRelative`), `frontend/src/components/progress/RecentActivity.jsx` (`useTimeAgo`), `frontend/src/locales/en.json`, `frontend/src/locales/fr.json` (remove the keys only those two helpers used)
- Modify: `frontend/src/api/content.js` (one function added)

**Interfaces:**
- Produces, in `src/lib/text.js`: `stripAccents(s: string): string` (NFD, combining marks removed); `foldText(s: string): string` (trimmed, lower case, accents stripped: the games' "same word" rule); `shuffle<T>(items: T[], random = Math.random): T[]` (Fisher-Yates on a copy); `stripArticle(french: string): string` (removes one leading `l'`, `le `, `la `, `les `, `un `, `une `, `des `, any case, as the four games do today).
- Produces, in `src/lib/media.js`: `resolveMediaUrl(raw: string | null | undefined, apiBase = API_BASE): string | null`: null for empty; a URL starting `http` as is; otherwise `apiBase` without its trailing `/api`, then `raw`. `API_BASE` is `import.meta.env?.VITE_API_URL || "/api"` (optional chaining, so `node --test` can load the module).
- Produces, in `src/api/content.js`: `getRandomWords(count: number, options?: { singleWord?, gendered? }): Promise<object[]>` = `getRandomVocabulary(count, options)` then `normalizeVocabResponse(res.data)`.
- The relative time stays `formatRelative(iso, lang, now)` in `src/lib/relativeTime.js` (already `Intl.RelativeTimeFormat`); after this task it is the only relative-time code.

- [ ] **Step 1: Write the failing unit tests** (`node:test`, like `relativeTime.test.js`):
  - `text.test.js`: `stripAccents("déménagé") === "demenage"`; `foldText("  Élève ") === "eleve"`; `shuffle([1,2,3], () => 0)` returns a new array with the same members and leaves the input unchanged; `stripArticle("l'école") === "école"`, `stripArticle("Les amis") === "amis"`, `stripArticle("lendemain") === "lendemain"`.
  - `media.test.js`: `resolveMediaUrl("/media/a.mp3", "/api") === "/media/a.mp3"`; `resolveMediaUrl("/media/a.mp3", "https://x.test/api") === "https://x.test/media/a.mp3"`; `resolveMediaUrl("https://cdn.test/a.mp3", "/api")` unchanged; `resolveMediaUrl("", "/api") === null`.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test src/lib/text.test.js src/lib/media.test.js`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement `lib/text.js`, `lib/media.js` and `getRandomWords`** as in Interfaces.

- [ ] **Step 4: Replace every copy.** In each file under Modify, import from `lib/text.js` / `lib/media.js` and delete the local `stripAccents`, `shuffle`, `resolveAudioUrl` and the `API_BASE_URL` constant used only for it. The six game pages are not touched here (their tasks rewrite them). `Settings.jsx`'s memory list uses `formatRelative(note.updated_at, i18n.language)`; `RecentActivity` uses `formatRelative(iso, i18n.language) || t("progress.overview.recent.recently")`. Remove `settings.memory.relativeTime.*` and `progress.overview.recent.{now,minutes,hours,yesterday,days}` (and their plural forms) from both locales, after `grep -rn "relativeTime\.\|recent\.\(now\|minutes\|hours\|yesterday\|days\)" src` shows no other user (the `./relativeTime.js` import in `relativeTime.test.js` also matches; it is not a user of the keys). List any test selector that changes (none is expected: no test pins these lines today). The two lists' copy changes on purpose ("5m ago" becomes "5 minutes ago", and after a week a short date): note it in the task report, Task 10 puts it in the PR text.

- [ ] **Step 5: Check there is one of each**

Run: `grep -rnE "function (stripAccents|shuffle|resolveAudioUrl|resolveMediaUrl|useTimeAgo)|const formatRelative" src --include=*.js --include=*.jsx | grep -v "src/lib/"`
Expected: only five game pages, `WordScramble`, `MissingLetter`, `SpeedRound`, `MatchPairs` and `ListeningChallenge` (rewritten in Tasks 5 to 7; `GenderSnap` has no local helper). `ExamExercise.jsx` no longer appears. (`pages/OurNotesReview.jsx`'s `const shuffle = () =>` is a button's action and does not match the pattern.)

- [ ] **Step 6: Run the tests and the gate**

Run: `npm run test:unit`, then `npx vitest run --maxWorkers=2 src/components src/pages/__tests__/Dictation.test.jsx src/pages/__tests__/GrammarDrill.test.jsx src/pages/__tests__/Quiz.test.jsx src/pages/__tests__/Progress.test.jsx src/pages/__tests__/Settings`, `npm run lint`.
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib frontend/src/api/content.js frontend/src/components frontend/src/utils/quizEnhancer.js frontend/src/pages/Dictation.jsx frontend/src/pages/GrammarDrill.jsx frontend/src/pages/ExamExercise.jsx frontend/src/pages/Settings.jsx frontend/src/locales
git commit -m "refactor(lib): one shuffle, accent fold, media URL and relative time (part of #107)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The games' round logic, pure and shared with the chat widgets

**Files:**
- Create: `frontend/src/lib/games.js`, `frontend/src/lib/games.test.js`, `frontend/src/components/blocks/inline/__tests__/inline.test.jsx` (no test covers the chat's game widgets today)
- Modify: `frontend/src/components/blocks/inline/{WordScrambleInline,MissingLetterInline,MatchPairsInline,SpeedRoundInline,ListeningChallengeInline,GenderSnapInline}.jsx` (use the rules below where the widget's rule is the same as the page's)

**Interfaces:**
- Consumes: `stripAccents`, `foldText`, `shuffle`, `stripArticle` (Task 1).
- Produces, in `src/lib/games.js` (every random choice takes `random = Math.random`, so tests fix it):
  - `scrambleLetters(target: string, random?): string[]`: the letters shuffled; reshuffled up to 10 times while equal to the original (today's rule).
  - `findLetter(letters: string[], used: number[], key: string): number`: the first unused tile equal to `key` ignoring case, else the first equal ignoring case and accents, else -1.
  - `sameWord(guess: string, target: string): boolean`: `foldText(guess) === foldText(target)`.
  - `pickBlanks(word: string, random?): number[]`: today's rule (the first letter stays; about 40 percent blank, at least 1; a word of 2 letters or fewer blanks index 1), sorted.
  - `buildSpeedQuestions(words: object[], count: number, { wrongRatio = 0.4, random } = {}): { french, english, shown, isCorrect, vocab }[]`: today's rule (a wrong translation is another word's English; `isCorrect` is true when `shown === english`).
  - `buildPairCards(words: object[], count: number, random?): { id, pairId, lang, text, vocab }[]`: two cards per word (`fr-<i>`, `en-<i>`), shuffled.
  - `pairScore(pairs: number, moves: number): { score: number, total: number }`: `score = pairs + max(0, pairs + 4 - moves)`, `total = pairs * 2` (today's formula).
  - `heardRight(guess: string, word: { french: string }): boolean`: `sameWord` against `stripArticle(word.french)` or `word.french`.
  - `listeningHint(target: string, hintsUsed: number): { pattern: string, length: number } | null`: null at 0; 1: first letter then `_` for the rest; 2 or more: first and last letter, `_` between.
  - `formatClock(seconds: number): string`: `m:ss`.

- [ ] **Step 1: Write the failing unit tests** in `games.test.js`, one `test` per function, with fixed `random` (for example `() => 0`) and made-up words: `scrambleLetters("gare", seq)` is a permutation of `g,a,r,e` and not `gare` when the sequence allows; `findLetter(["e","é","t"], [0], "e") === 1`; `findLetter(["a"], [], "z") === -1`; `sameWord("Demenager ", "déménager")`; `pickBlanks("bonjour", () => 0.5)` has 2 indices, none 0; `pickBlanks("le", ...)` is `[1]`; `buildSpeedQuestions` with `wrongRatio: 0` gives all `isCorrect`, with `1` gives none whose `shown` equals its `english` when other words exist; `buildPairCards(words, 3)` has six cards, two per `pairId`; `pairScore(6, 6)` is `{ score: 10, total: 12 }`, `pairScore(6, 20)` is `{ score: 6, total: 12 }`; `heardRight("ecole", { french: "l'école" })` and `heardRight("l'ecole", ...)`; `listeningHint("maison", 1).pattern === "m_____"`, `listeningHint("maison", 2).pattern === "m____n"`; `formatClock(65) === "1:05"`.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test src/lib/games.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `lib/games.js`** as in Interfaces (move the bodies from the six pages; no new rule).

- [ ] **Step 4: The chat widgets use them.** Each inline widget replaces its own comparison or builder with the shared one where the rule is the same (Word scramble: `sameWord`; Missing letter: `sameWord`, and `pickBlanks` if its blanking rule is the page's; Match pairs: `buildPairCards`; Speed round: `buildSpeedQuestions` if it builds the same questions; Listening: `heardRight`). The three widgets that strip the article with their own copy of the regex (`MissingLetterInline`, `ListeningChallengeInline`, `GenderSnapInline`) use `stripArticle` (Task 1) instead. Where a widget's rule differs on purpose (for example Word scramble inline keeps the article and drops spaces; Missing letter inline blanks one letter), keep the widget's behaviour and say so in the task report. Their look, copy and `InlineRoundWidget` stay as they are (Owner question 4).

- [ ] **Step 5: Smoke-test the changed widgets** in `blocks/inline/__tests__/inline.test.jsx` (mock `../../../../api/content` and `../../../../api/media`, fix `Math.random`, made-up words), one test per widget changed in Steps 4 and Task 1, each rendering the widget, playing one answer and checking its right or wrong line: `it("word scramble inline: spelling the word is right")`, `it("missing letter inline: the right letter is right")`, `it("match pairs inline: a pair stays matched")` (the cards from `buildPairCards`), `it("speed round inline: answering the shown translation is judged")` (the question from `buildSpeedQuestions` if used), `it("listening inline: the word without its article is right")`, `it("gender snap inline: the right article is right")`.

- [ ] **Step 6: Run the tests and the gate**

Run: `npm run test:unit`, `npx vitest run --maxWorkers=2 src/components/blocks src/pages/__tests__/Assistant.test.jsx`, `npm run lint`, and `grep -rn "replace(/^(l'" src --include=*.jsx --include=*.js | grep -v "src/lib/"`.
Expected: all PASS; the grep shows only the four game pages that still strip the article themselves (`WordScramble`, `MissingLetter`, `GenderSnap`, `ListeningChallenge`, rewritten in Tasks 5 to 7), no widget.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib/games.js frontend/src/lib/games.test.js frontend/src/components/blocks/inline
git commit -m "refactor(games): pure round logic shared by the mini-games and the chat widgets (part of #107)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `useMiniGame`, `GameShell`, `GameResults`, `useCountdown`, and two optional pattern props

**Files:**
- Create: `frontend/src/components/games/useMiniGame.js`, `useCountdown.js`, `GameShell.jsx`, `GameResults.jsx`, `GameTimer.jsx`, `index.js`, `__tests__/games.test.jsx`
- Modify: `frontend/src/components/patterns/exercise/ExerciseEnd.jsx` (optional `summary`), `frontend/src/components/patterns/exercise/AnswerButtons.jsx` (optional `busy`)
- Test: `frontend/src/components/patterns/exercise/__tests__/exercise.test.jsx` (tests added, none changed)
- Modify: `frontend/src/locales/en.json`, `fr.json` (`miniGames.*` shared strings: `loading`, `short`, `loadError`, `scoreNotSaved`, `xp`, `results`, `right`, `wrong`, `timeUp`, `skipped`, `noAnswer`, `seeResults`, `timer.left`, `timer.tenLeft`, `back`, `comingSoonLine`)

**Interfaces:**
- Consumes: `getRandomWords` (Task 1); `submitMiniGameScore(game, score, total)` from `api/gamification`; `useToast`; the Exercise pieces.
- Produces:
  - `ExerciseEnd({ ..., summary })`: `summary` (optional node) is drawn in place of the two count lines ("N of M right", "N to review"); without it the end is exactly as today.
  - `AnswerButtons({ ..., busy })`: `busy` (optional boolean): the buttons stay enabled and focusable but carry `aria-disabled="true"`, ignore clicks and their digit keys; without it nothing changes. `disabled` keeps its meaning.
  - `useMiniGame({ game: string, load: () => Promise<Item[]>, min: number, enabled = true })` returns `{ phase, round, items, index, item, results, right, answered, answer, next, finish, again, retry, xp }`:
    - `load` may be an inline arrow (the pages pass one): the hook keeps the latest `load` in a ref and calls it only on mount, on `again()` and on `retry()`, never because `load` changed identity.
    - `enabled`: when false, `load` is never called and nothing is sent (`phase` stays `"loading"`); a page that cannot play (Gender snap for a learner of English, Task 6) passes `enabled: false`.
    - `phase`: `"loading" | "error" | "short" | "playing" | "done"` (`"short"` when `load` gives fewer than `min` items).
    - `round`: a number that changes on `again()`; a page keys its board by `` `${round}-${index}` `` so a new word starts clean.
    - `results`: `{ item, correct, ...extra }[]` in answer order; `right`: how many are correct (derived from `results`, never a separate counter).
    - `answer(correct: boolean, extra?: object): boolean`: records the current item's result once (a ref keyed by round and index); a second call for the same item returns false and changes nothing. `answered` is true once it did.
    - `next(): void`: the next item, or `finish()` after the last; once per item (a second call before the index moved is ignored).
    - `finish(score?: { score: number, total: number }): void`: once per round: `phase` becomes `"done"` and `submitMiniGameScore(game, score ?? right, total ?? items.length)` is sent; its `xp_earned` becomes `xp`; a failure shows the toast `miniGames.scoreNotSaved` (error). Reads the results from a ref, so a finish from a timer sends the real score.
    - `again(): void`: a new round in place: results cleared, `round` changed, `load` called again, `phase` `"loading"`.
    - `retry(): void`: after `"error"`, loads again.
    - `xp`: `number | null`.
    - A load or score answer that settles after unmount or after `again()` (a generation ref) changes nothing and shows nothing.
  - `useCountdown({ seconds: number, running: boolean, onEnd: () => void, resetKey })` returns `left: number`: one `setInterval` while `running`; `left` restarts at `seconds` when `resetKey` changes; `onEnd` runs once when `left` reaches 0, from an effect (never inside a state updater); the interval clears when not running and on unmount.
  - `GameShell({ title, game, done, total, backTo = "/mini-games", unavailable = false, children })`: `EXERCISE_PAGE` > `ExerciseBar` (`title`, `done`, `total`, `backTo`) > `EXERCISE_BODY` > first `unavailable`, checked before any phase: an `ExerciseCard` with `PageState kind="empty" on="panel"` (`common.comingSoonForEnglish` and `miniGames.comingSoonLine`, action a `Link` to `/mini-games`, `EXERCISE_ACTION.secondary`, `miniGames.back`); then by `game.phase`: `"loading"`: `PageState kind="loading"` (`miniGames.loading`); `"error"`: an `ExerciseCard` with `PageState kind="error" on="panel"` (`miniGames.loadError`, `onRetry` = `game.retry`, its `messageRef` kept); `"short"`: the same empty card as `unavailable` with `miniGames.short`; otherwise `children`.
  - Focus rules of `GameShell` (every game relies on them): never on the first load. After Again (`game.round` above 0) and after a Retry, once the new round reaches `"playing"`, it calls `focusExerciseCard()` once, unless focus is already inside the card (a field with `autoFocus`, as in Missing letter and Listening, wins). After a Retry that fails again, focus goes to the error line (`messageRef`).
  - `GameResults({ game, total, summary, extra, renderResult })`: `ExerciseEnd` with `right` = `game.right`, `total` (default `game.results.length`), `review` = total minus right, `onAgain` = `game.again`, `backTo` `/mini-games`, `backLabel` `miniGames.back`, `summary`; `children`: `extra` (a page's own line), the XP line (`miniGames.xp` with `game.xp`, only when `game.xp > 0`), and, when there are results, a list (`aria-label` `miniGames.results`, in a `text-left` inner `div`) of `game.results`, each drawn by `renderResult(result)` or by default: the French word (`lang="fr"`, semibold) and the English one, with `SuccessIcon` plus the screen-reader word `miniGames.right` in `text-ok`, or `CloseIcon` plus `miniGames.wrong` in `text-fg`.
  - `GameTimer({ left: number, total: number })`: `role="timer"` with the text `miniGames.timer.left` ("{{count}} s left") and a `ProgressBar` (`value` = left / total, `label` the same text); a visually hidden polite line says `miniGames.timer.tenLeft` once when `left` first reaches 10 (only when `total` > 10).

- [ ] **Step 1: Write the failing pattern tests** in `exercise.test.jsx`:
  - `describe("ExerciseEnd")`: `it("a page's own summary replaces the counts")`: with `summary={<p>6 pairs in 9 moves</p>}`, `getByText("6 pairs in 9 moves")` is in the region "Session done" and `queryByText(/right$/)` is null; Again and the way back are there.
  - `describe("AnswerButtons")`: `it("while busy, the buttons keep focus and take no answer")`: two options; focus the first; rerender with `busy`; it still has focus, has `aria-disabled="true"` and no `disabled`; a click and the key `1` do not call `onChoose`. `it("without busy, nothing changes")`: no `aria-disabled`.

- [ ] **Step 2: Write the failing game-kit tests** in `components/games/__tests__/games.test.jsx`. Mock `../../../api/gamification` and `../../../contexts/ToastContext`. A small probe component renders the hook's state and buttons for `answer(true)`, `answer(false)`, `next()`, `again()`:
  - `it("loads the items, plays them in order and finishes with the score once")`: three items; answer right, next, wrong, next, right, next; `phase` is `done`; `submitMiniGameScore` called once with `("word_scramble", 2, 3)`; `xp` shows 6.
  - `it("records one answer per item however fast it is called")`: `answer(true)` twice in one `act`: one result; `next()` twice: index 1, not 2.
  - `it("too few items is short; a failed load is an error, and retry loads again")`.
  - `it("keeps an inline load: a rerender does not load again")`: the probe passes `load` as a new arrow on every render and rerenders twice; `load` called once.
  - `it("when not enabled, loads nothing and sends nothing")`: `enabled: false`; `load` never called; `phase` `loading`.
  - `it("finish takes the game's own score")`: `finish({ score: 10, total: 12 })` sends `("match_pairs", 10, 12)`.
  - `it("a score that cannot be saved says so once")`: rejects; `showToast` called once with `en.miniGames.scoreNotSaved`, `"error"`.
  - `it("Again starts a new round in place")`: after the end, `again()`: `load` called twice, `results` empty, `round` changed, `phase` `playing`.
  - `it("a first load that settles after Again changes nothing")`: the first `load` pending, `again()`, the second resolves with other items, then the first resolves: the items are the second round's.
  - `it("a score that fails after leaving shows nothing")`: the score pending, unmount, reject: `showToast` not called.
  - `useCountdown`: `it("counts down and ends once, outside state updates, even in StrictMode")` (fake timers, rendered in `<StrictMode>`, `seconds: 3`: after 3 s `onEnd` called exactly once); `it("stops when not running and when unmounted")` (after unmount `vi.getTimerCount()` is 0); `it("starts again when its reset key changes")`.
  - `GameShell`: `it("shows the bar with Leave to the mini-games in every state")` (loading, error, short, playing); `it("unavailable shows the coming card before any phase")` (with `game.phase` `"loading"` and `"short"`); `it("after Again the new round's card takes focus")`; `it("after Again a field that took focus keeps it")` (the child renders an `autoFocus` input); `it("after a Retry that works the card takes focus; after one that fails, the error line")`.
  - `GameTimer`: `it("says the time left and announces ten seconds once")`.
  - `GameResults`: `it("ends with the counts, the XP and each word; Again calls again")`.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/components/patterns/exercise src/components/games`
Expected: the new tests FAIL.

- [ ] **Step 4: Implement `summary` and `busy`** as in Interfaces; update both components' comments.

- [ ] **Step 5: Implement `components/games`** as in Interfaces; `index.js` exports the five. Add the shared `miniGames.*` keys (English as the pages say it today where they say it, French with "tu").

- [ ] **Step 6: Run the tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/components/patterns src/components/games`, `npm run lint`.
Expected: all PASS; every existing pattern test unchanged.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/games frontend/src/components/patterns/exercise frontend/src/locales
git commit -m "feat(games): useMiniGame, GameShell, GameResults and a countdown; ExerciseEnd summary, AnswerButtons busy (part of #107, #110)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Mini-games hub on the Library pattern; the kit plumbing

**Files:**
- Modify: `frontend/src/pages/MiniGames.jsx`
- Create: `frontend/src/pages/__tests__/MiniGames.test.jsx`
- Modify: `frontend/src/App.jsx` (one route line), locales (`miniGames.title`, `line`, `listLabel`, `names.*`, `descriptions.*`, `tags.*`)
- Create: `frontend/src/kit/places/practice2.js`, `frontend/src/kit/fixtures/practice2.js`, `frontend/src/kit/fixtures/examSession.json`
- Create: `frontend/src/test/localeKeys.js` (the one recursive key-list helper for locale tests)
- Modify: `frontend/src/kit/kitState.js` (`PLACE_SCREENS`), `frontend/src/kit/fixtures/index.js`, `frontend/src/kit/fixtures/learning.js` (export `WORDS`, nothing else), `frontend/src/kit/__tests__/kit.test.jsx` (tests added), locales (`kit.screens.practice2-*`)
- Create (outside the repo): the screenshot script (Shared tooling)

**Interfaces:**
- Consumes: `LibraryHeader`, `TileGrid`, `Tile`, `LIBRARY_PAGE` from `components/patterns/library`; `ComingSoonBadge`; `isAvailable`.
- Produces: `keyPaths(o: object, prefix = ""): string[]` in `src/test/localeKeys.js`: every leaf key of a locale object as a dotted path (the helper `Dictation.test.jsx` and six other tests each copy today; those copies stay, the PR says so). Every Practice 2 test that says "with the same keys" uses it: `expect(keyPaths(fr.miniGames.wordScramble)).toEqual(keyPaths(en.miniGames.wordScramble))`.
- Produces: the games' ids in copy, used by Tasks 5 to 7: camelCase, the same as the sub-namespaces: `wordScramble`, `matchPairs`, `genderSnap`, `speedRound`, `missingLetter`, `listening`. `miniGames.names.<id>`, `miniGames.tags.<id>` and `miniGames.descriptions.<id>` use them (so Listening's name is `miniGames.names.listening`). The hub's game list carries that `id` next to its route (`{ id: "wordScramble", to: "/mini-games/word-scramble" }`); kebab case is only in routes.
- Produces: `PRACTICE2_SCREENS` (`{ id, route, learner }[]`) and `practice2Routes` (`{ method, path, reply }[]`). `examSession.json`: a made-up start response `{ session_id: 41, section: "CE", cefr_level: "B1", mode: "practice", time_limit_seconds: 0, exercises: [ two CE exercises, the first with a passage of four short paragraphs and two four-option questions, the second with one question ] }`.

- [ ] **Step 1: Write the failing tests.** `MiniGames.test.jsx` mocks `../../contexts/AuthContext`:
  - `it("is a library on the sky")`: `shellRoute("mini-games")` is `{ element: "<Surface sky><MiniGames /></Surface>", inGroup: false }`.
  - `it("lists the six games as tiles, each a link to its game")`: `getByRole("list", { name: en.miniGames.listLabel })` has six links, in today's order, `href`s `/mini-games/word-scramble` to `/mini-games/listening-challenge`; each named by its name and its line (`<tag> · <description>`).
  - `it("for a learner of English, Gender snap is dimmed under Coming soon")`: `getByLabelText(en.common.comingSoon)` near the Gender snap link; the other five are not.
  - `it("speaks French with tu, with the same keys")`: `keyPaths(fr.miniGames)` equals `keyPaths(en.miniGames)` (`src/test/localeKeys.js`, written in this task; not `GrammarHub.test.jsx`'s top-level list), and the hub's line in French has no "vous".
  `kit.test.jsx`, added: `it.each(PRACTICE2_SCREENS ...)("the Practice 2 frame %s has a name in both locales")`; `it("PLACE_SCREENS holds the Practice 2 frames")` (`arrayContaining`); `it("the mini-games frame shows the six games on the fixtures")`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/MiniGames.test.jsx src/kit`
Expected: FAIL.

- [ ] **Step 3: Move `MiniGames` onto the pattern.** `LIBRARY_PAGE` > `LibraryHeader` (`eyebrow` `shell.places.practice`, `title` `miniGames.title`, `line` `miniGames.line`) > `TileGrid label={t("miniGames.listLabel")}` of `Tile` (`<id>` the camelCase id from Interfaces; `title` = `miniGames.names.<id>`, `status` = `miniGames.tags.<id>` and `miniGames.descriptions.<id>` joined by " · ", no `progress`, `to` the game). Gender snap's tile is wrapped in `ComingSoonBadge available={isAvailable("gender_snap", user?.target_language)}` as today (its link still works; Task 6 shows English learners a "coming" card on the game). No `PageHeader`, gradients, `staggerDelay`, `animate-*`.

- [ ] **Step 4: Route and copy.** Remove `mini-games` from the column group; add `<Route path="mini-games" element={<Surface sky><MiniGames /></Surface>} />` beside the other library routes, with a comment line naming Practice 2's pages. Add the keys (English as the page says it today; French with "tu").

- [ ] **Step 5: Kit plumbing.** `places/practice2.js`: `PRACTICE2_SCREENS = [{ id: "practice2-mini-games", route: "/mini-games", learner: "fr" }]` and a comment like `places/practice.js`'s; join it into `PLACE_SCREENS`. `fixtures/practice2.js`: `practice2Routes` with `get /content/vocabulary/random/` answering `WORDS[learner]` (imported from `learning.js`, now exported) when `params.count` is missing or 1, and otherwise the first `count` of 24 made-up French words (`french`, `english`, `part_of_speech`, `gender` `m` or `f` on 14 of them; with `params.gendered` only those), the first of them `le réfrigérateur` (13 letters without its article, so the Word scramble frame shows it) and one of words 2 to 6 with a long English meaning (`the little shop on the corner that sells newspapers`, so the Match pairs frame, 6 pairs by default, shows it); `post /gamification/mini-game/score/` answering `{ xp_earned: 12 }`. Spread it in `ROUTES` after `askRoutes` (with the other place projects; update the comment). Add `kit.screens.practice2-mini-games` in both locales. Write the screenshot script.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/MiniGames.test.jsx src/kit src/__tests__ src/components/shell`, then `npm test -- --maxWorkers=2`, `npm run lint`, `npm run kit:build`.
Expected: all PASS (the Today frames still get their one word from `/content/vocabulary/random/`).

- [ ] **Step 7: Screenshots.** Shots for `practice2-mini-games=/mini-games`; check the tiles share one height and long game names wrap inside their tile at 320 px.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/MiniGames.jsx frontend/src/pages/__tests__/MiniGames.test.jsx frontend/src/App.jsx frontend/src/locales frontend/src/kit frontend/src/test/localeKeys.js
git commit -m "feat(games): the mini-games hub on the Library pattern, on the sky" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Word scramble and Missing letter on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/WordScramble.jsx`, `frontend/src/pages/MissingLetter.jsx`
- Create: `frontend/src/pages/__tests__/WordScramble.test.jsx`, `frontend/src/pages/__tests__/MissingLetter.test.jsx`
- Modify: `frontend/src/App.jsx` (two route lines), locales (`miniGames.wordScramble.*`, `miniGames.missingLetter.*`), `frontend/src/kit/places/practice2.js`, locales (`kit.screens.practice2-word-scramble`), `frontend/src/kit/__tests__/kit.test.jsx` (one test added)

**Interfaces:**
- Consumes: `useMiniGame`, `useCountdown`, `GameShell`, `GameResults`, `GameTimer` (Task 3, with `GameShell`'s focus rules: a field with `autoFocus` keeps focus after Again); `scrambleLetters`, `findLetter`, `sameWord`, `pickBlanks` (Task 2); `stripArticle` (Task 1); the ids `wordScramble`, `missingLetter` and `keyPaths` (Task 4); `ExerciseCard`, `ExerciseFeedback`, `useExerciseKeys`, `focusExerciseCard`, `EXERCISE_ACTION`; `AudioPlayButton`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing tests.** Both files mock `../../api/content` (`getRandomWords` resolving three words: `{ french: "la gare", english: "station" }`, `{ french: "le pont", english: "bridge" }`, `{ french: "doucement", english: "gently" }`), `../../api/gamification` (`submitMiniGameScore` resolving `{ data: { xp_earned: 6 } }`), `../../api/media`, `../../contexts/ToastContext`, `../../contexts/AuthContext` (a learner of French, `preferences: { word_scramble_rounds: 3, word_scramble_timer: 30, missing_letter_rounds: 3 }`), fix `Math.random` with `vi.spyOn` so letter order and blanks are known, and import `en`/`fr`.

  `WordScramble.test.jsx`:
  - `it("is an exercise on the sky in focus")`: `shellRoute("mini-games/word-scramble")` is `{ element: "<Surface sky focus><WordScramble /></Surface>", inGroup: false }`.
  - `it("asks for the French word for the English one; the bar counts words and leads back")`: `getByRole("region", { name: "station" })`; the bar's count `"0 of 3"`; Leave `href` `/mini-games`; a `GameTimer` reads `"30 s left"`.
  - `it("the letter tiles are buttons a keyboard reaches (#113)")`: the group `en.miniGames.wordScramble.letters` holds four buttons, none with `tabindex="-1"`; the answer group holds no button while its slots are empty; `userEvent.tab()` from the card reaches the first tile; Enter on it places its letter in the answer (the group `en.miniGames.wordScramble.answer` shows it, now as one button that takes it back).
  - `it("typing a letter places a matching tile, accents aside; Backspace takes the last back")`.
  - `it("wraps its tiles at 320 px")`: the two groups have `flex-wrap`.
  - `it("spelling the word shows Right with the word, focus on the card")`: type `g`,`a`,`r`,`e`; `findByText(en.exercise.feedback.right)`; the region has focus; `"1 of 3"`.
  - `it("a wrong spelling is struck through with the word beside it")`.
  - `it("Enter continues once")`: Enter twice after the feedback: the card asks "bridge", not "gently".
  - `it("time running out counts as wrong once, even in StrictMode (#110)")`: rendered in `<StrictMode>`, fake timers, advance 30 s: one feedback, `why` `en.miniGames.timeUp`; finishing later sends the score with that word wrong once (`submitMiniGameScore` called with `("word_scramble", 2, 3)` after the other two are right).
  - `it("Skip counts as wrong and shows the word")`.
  - `it("ends with the score, the XP and each word, sent once")`: heading `en.exercise.end.title`; `"2 of 3 right"`; `"+6 XP"`; a list `en.miniGames.results` of three; `submitMiniGameScore` called once.
  - `it("Again starts a new round in place")`: `getRandomWords` called twice; the region "station" has focus; `"0 of 3"`.
  - `it("leaving stops the timer")`: fake timers, unmount mid-word: `vi.getTimerCount()` is 0; advance 60 s: `submitMiniGameScore` not called.
  - `it("too few words says so with the way back; a failed load offers Retry")`.
  - `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.wordScramble`).

  `MissingLetter.test.jsx`:
  - `it("is an exercise on the sky in focus")` (`mini-games/missing-letter`, `<MissingLetter />`).
  - `it("shows the English word and the French word with its blanks as letter fields")`: region "station"; the blanks are `textbox`es named `en.miniGames.missingLetter.blank` with their place ("Letter 2 of 4"), `maxLength` 1, `lang="fr"`; the first has focus.
  - `it("a phone can type: each blank is a field, typing moves on, Backspace in an empty blank goes back")`.
  - `it("filling every blank checks the word: Right, focus on the card")`.
  - `it("a wrong letter costs a life and shows the word")`: `en.miniGames.missingLetter.lives` reads 2 of 3.
  - `it("Enter continues once; out of lives the game ends")`: with five words and `missing_letter_rounds: 5`, three wrong words: the end shows after the third; the score sent is `("missing_letter", 0, 5)` (today's total is the words loaded).
  - `it("Skip costs a life; Clear empties the blanks")`.
  - `it("after Next the next word's first blank has focus")`.
  - `it("Again starts a new round in place")`: `getRandomWords` called twice; the new word's first blank has focus (not the card).
  - `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.missingLetter`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/WordScramble.test.jsx src/pages/__tests__/MissingLetter.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Move `WordScramble` onto the pattern.** `useMiniGame({ game: "word_scramble", load: () => getRandomWords(rounds, { singleWord: true }).then((ws) => ws.map((w) => ({ ...w, target: stripArticle(w.french) }))), min: 3 })`; `GameShell` (title `miniGames.names.wordScramble`, `done` = index plus 1 once answered, `total` = items). The board, keyed by `` `${round}-${index}` ``, in one `ExerciseCard` labelled by the English word: `GameTimer` (`useCountdown` with the preference's seconds, `running` while unanswered, `onEnd` = `answer(false, { timedOut: true })`), the part of speech and the article hint as quiet lines (`lang="fr"`), the answer slots (a labelled group: only a filled slot is a button, and it takes its letter back; an empty slot is a plain box, not focusable, its place said in words for screen readers), the tiles (a labelled group of glass buttons at least 44 px, a used one `aria-disabled`), both `flex flex-wrap justify-center`. No `tabIndex={-1}` anywhere (#113). Keys through `useExerciseKeys`: every letter key (`findLetter`) and Backspace while unanswered; Enter and Space continue once answered. The word is checked with `sameWord` when the slots are full. After the answer: `ExerciseFeedback` keyed by index (`correct`, `given` = the placed letters or `miniGames.noAnswer`, `expected` = `french`, `why` = `miniGames.timeUp` or `miniGames.skipped` when so, `lang="fr"`), `AudioPlayButton text={french}` when right, Next (`miniGames.wordScramble.next`, or `miniGames.seeResults` on the last); `focusExerciseCard()` after the answer and after Next. Skip and Clear are `EXERCISE_ACTION.secondary` buttons. The end: `GameResults`. No timer logic inside a state updater (#110).

- [ ] **Step 4: Move `MissingLetter` onto the pattern.** Same shell and keys (`game: "missing_letter"`, `min: 3`), with one difference in focus: after Next and after Again the next word's first blank takes focus (`autoFocus`), not the card (`GameShell` leaves a focused field alone, Task 3); the card takes focus only after an answer. The word in the card: kept letters as text, each blank an `Input`-styled one-letter field (`maxLength={1}`, `autoComplete="off"`, `autoCapitalize="off"`, `spellCheck={false}`, `lang="fr"`, `aria-label` `miniGames.missingLetter.blank` with its place), the first one `autoFocus` for each word; typing moves focus to the next empty blank, Backspace in an empty blank clears the previous and moves there. When all are filled the word is checked per letter with `sameWord`; the fields are replaced by the letters (a right one `text-ok`, a wrong one struck with its letter beside it), then `ExerciseFeedback` and Next, focus on the card. Lives: a text line `miniGames.missingLetter.lives` ("{{count}} of {{max}} lives") with the dots `aria-hidden`; a wrong word or Skip costs one; with none left, Next ends the game (`finish()`). The end shows the lives line as `extra`.

- [ ] **Step 5: Routes, copy, frame.** Both routes leave the column group as `<Surface sky focus>` lines beside the other exercises. Add the keys. Frame `{ id: "practice2-word-scramble", route: "/mini-games/word-scramble", learner: "fr" }` and its kit name; a kit test `it("the word scramble frame starts a round on the fixtures")` (the letters group has buttons).

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/WordScramble.test.jsx src/pages/__tests__/MissingLetter.test.jsx src/kit src/__tests__`, then `npm test -- --maxWorkers=2`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 7: Screenshots.** Shots for `practice2-word-scramble=/mini-games/word-scramble`; check the tiles wrap inside the card at 320 px.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/WordScramble.jsx frontend/src/pages/MissingLetter.jsx frontend/src/pages/__tests__/WordScramble.test.jsx frontend/src/pages/__tests__/MissingLetter.test.jsx frontend/src/App.jsx frontend/src/locales frontend/src/kit
git commit -m "feat(games): word scramble and missing letter on the Exercise pattern; tiles and blanks reachable by keyboard and phone (part of #110, #113)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Speed round and Gender snap on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/SpeedRound.jsx`, `frontend/src/pages/GenderSnap.jsx`
- Create: `frontend/src/pages/__tests__/SpeedRound.test.jsx`, `frontend/src/pages/__tests__/GenderSnap.test.jsx`
- Modify: `frontend/src/App.jsx` (two route lines), locales (`miniGames.speedRound.*`, `miniGames.genderSnap.*`), `frontend/src/kit/places/practice2.js`, locales (`kit.screens.practice2-gender-snap`)

**Interfaces:**
- Consumes: Task 3's kit (`useMiniGame`'s `enabled`, `GameShell`'s `unavailable` checked before any phase); `AnswerButtons` with `busy`; `buildSpeedQuestions`; `isAvailable("gender_snap", lang)`; the ids `speedRound`, `genderSnap` and `keyPaths` (Task 4).
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing tests** (mocks as Task 5; `preferences: { speed_round_questions: 3, speed_round_timer: 45, gender_snap_rounds: 5 }`; fake timers).

  `SpeedRound.test.jsx`:
  - `it("is an exercise on the sky in focus")` (`mini-games/speed-round`, `<SpeedRound />`).
  - `it("counts in 3, 2, 1, then asks whether the translation is right")`: a status shows `3`; after 3 s the region is named by the French word, the shown translation beside it, `"45 s left"`.
  - `it("True and False answer by button, by key 1 and 2, by the arrows and by T, F and V")`.
  - `it("one answer however fast keys come")`: `keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}")` in one go: one result; the bar `"1 of 3"`; while the result shows, the buttons are `aria-disabled`; a click on True then a click on False in the same tick: one result, and the clicked button keeps focus.
  - `it("time running out ends the game and sends the real score (#110)")`: answer two right, advance to 0 s: the end shows; `submitMiniGameScore` called once with `("speed_round", 2, 3)`.
  - `it("ends with each question, what was shown and the answer")`; `it("Again counts in again and starts a new round in place")`.
  - `it("leaving stops the timer and the count-in")`: unmount during the count-in and, in a second render, mid-game: `vi.getTimerCount()` is 0; advance 60 s: `submitMiniGameScore` not called.
  - `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.speedRound`).

  `GenderSnap.test.jsx` (`getRandomWords` resolving five gendered words):
  - `it("is an exercise on the sky in focus")` (`mini-games/gender-snap`, `<GenderSnap />`).
  - `it("asks le or la for a word without its article")`: region named `gare`, the English word, the buttons `en.miniGames.genderSnap.la` and `.le` (each "la, feminine" / "le, masculine" in words).
  - `it("answers by button, by key 1 and 2 and by the arrows")`: `{ArrowLeft}` on "la gare" is Right, shows "la gare".
  - `it("a swipe past the threshold answers; a short drag springs back")`: `pointerDown` at x 100, `pointerMove` to 200, `pointerUp`: answered le; a 30 px drag: not answered.
  - `it("one answer however fast keys come")`: two arrows in one go: one result; the next word comes after the pause and the fly (advance 1200 + 450 ms); the element that had focus before the keys still has it. A click on the la button twice in one tick: one result, and the button keeps focus.
  - `it("ends with each word and its article")`; `it("Again starts a new round in place")`.
  - `it("leaving during the pause changes nothing")`: answer the last word, unmount during the 1200 ms pause: `vi.getTimerCount()` is 0; advance 2 s: `submitMiniGameScore` not called.
  - `it("a learner of English sees it is coming, with the way back")`: `en.common.comingSoonForEnglish` and a link to `/mini-games`; `getRandomWords` not called.
  - `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.genderSnap`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/SpeedRound.test.jsx src/pages/__tests__/GenderSnap.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Move `SpeedRound` onto the pattern.** `useMiniGame({ game: "speed_round", load: () => getRandomWords(count * 2, { singleWord: true }).then((ws) => (ws.length < count ? [] : buildSpeedQuestions(ws, count))), min: 1 })` (fewer than `count` words is `"short"`, as today). The count-in: a card with a big number in a `role="status"` line (`3`, `2`, `1`, then `miniGames.speedRound.go`), `useCountdown` of 3 s; no bounce under reduced motion. Then the game clock (`useCountdown` of the preference, `onEnd` = `finish()`, which reads the results from the hook's ref: the real score, #110). The card is labelled by the French word (`lang="fr"`), the shown translation below; `AnswerButtons` with False (`tone` neutral) and True, `busy` while the 500 ms result shows, `keysHint` `miniGames.speedRound.keys` (the arrows and T, F, V); the page binds ArrowLeft, ArrowRight, `t`, `f`, `v` (and upper case) to the same `answer`, ignored while busy. The result: one line in the card (`ExerciseFeedback` keyed by index, `given` = the learner's "true"/"false" in words, `expected` = the right one, `why` = `miniGames.speedRound.itMeant` with the real translation when the shown one was wrong); after 500 ms `next()`, a timer cleared on unmount. The end: `GameResults` with `total` = answered, each result showing the word, the shown translation and Right or Not quite.

- [ ] **Step 4: Move `GenderSnap` onto the pattern.** `const available = isAvailable("gender_snap", user?.target_language)`; `GameShell` with `unavailable={!available}` (checked before any phase, Task 3) and `useMiniGame({ ..., enabled: available })`, so no request is made then. `load` = `getRandomWords(rounds, { singleWord: true, gendered: true })` mapped to `{ ...w, display: stripArticle(w.french), isM: w.gender === "m" }`, `min: 5`. The card is the `ExerciseCard` itself, labelled by the word (`lang="fr"`), with the pointer handlers and the transform style (as `SRSReview` drags its card): the swipe threshold 60 px, the drag overlays show "la" / "le" as text (no pink or blue), a fly-off of 350 ms with `motion-reduce:transition-none`. `AudioPlayButton`, the English word, the part of speech. `AnswerButtons` (la, le; `busy` from the answer until the next word; `keysHint` `miniGames.genderSnap.keys`); the page binds ArrowLeft and ArrowRight. The result in the card (`ExerciseFeedback`, `given` = the chosen article with the word, `expected` = the right one) for 1200 ms, then the fly, then `next()`; both timers in refs, cleared on unmount and on Again. The end: `GameResults` with each word drawn with its article.

- [ ] **Step 5: Routes, copy, frame.** Two `<Surface sky focus>` route lines. Keys. Frame `{ id: "practice2-gender-snap", route: "/mini-games/gender-snap", learner: "fr" }` and its kit name.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/SpeedRound.test.jsx src/pages/__tests__/GenderSnap.test.jsx src/kit src/__tests__`, then `npm test -- --maxWorkers=2`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 7: Screenshots.** Shots for `practice2-gender-snap=/mini-games/gender-snap`.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/SpeedRound.jsx frontend/src/pages/GenderSnap.jsx frontend/src/pages/__tests__/SpeedRound.test.jsx frontend/src/pages/__tests__/GenderSnap.test.jsx frontend/src/App.jsx frontend/src/locales frontend/src/kit
git commit -m "feat(games): speed round and gender snap on the Exercise pattern; one answer per word and the real score on time out (part of #110)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Match pairs and Listening challenge on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/MatchPairs.jsx`, `frontend/src/pages/ListeningChallenge.jsx`
- Create: `frontend/src/pages/__tests__/MatchPairs.test.jsx`, `frontend/src/pages/__tests__/ListeningChallenge.test.jsx`
- Delete: `frontend/src/hooks/useScoreSubmitErrorToast.js` (no user left)
- Modify: `frontend/src/App.jsx` (two route lines), locales (`miniGames.matchPairs.*`, `miniGames.listening.*`), `frontend/src/kit/places/practice2.js`, locales (`kit.screens.practice2-match-pairs`)

**Interfaces:**
- Consumes: Task 3's kit (`finish({ score, total })`, `summary`, `GameShell`'s focus rules: Listening's `autoFocus` field keeps focus after Again); `buildPairCards`, `pairScore`, `heardRight`, `listeningHint`, `formatClock`; `generateTTS`; `resolveMediaUrl`; the ids `matchPairs`, `listening` and `keyPaths` (Task 4).
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing tests** (mocks as Task 5; `preferences: { match_pairs_count: 3, match_pairs_preview: 3, listening_challenge_rounds: 3 }`; a stub `window.Audio` recording `src`, with `play` resolving and `pause`).

  `MatchPairs.test.jsx`:
  - `it("is an exercise on the sky in focus")` (`mini-games/match-pairs`, `<MatchPairs />`).
  - `it("shows every card face up for the look, then turns them down")`: a status `en.miniGames.matchPairs.look` with `3`; six card buttons named by their words; after 3 s they are named `en.miniGames.matchPairs.faceDown` with their place.
  - `it("the cards are buttons in the tab order; Enter turns one")`.
  - `it("a pair stays turned and is announced; a miss turns back after a moment")`: a polite status says the match; a miss: both turn back after 800 ms; a third card pressed during the 800 ms is ignored.
  - `it("a turned or matched card keeps focus and takes no press")`: `aria-disabled="true"`, never `disabled`.
  - `it("finding every pair ends with the moves and the time, and sends today's score")`: three pairs in three moves: `summary` text `en.miniGames.matchPairs.summary` (pairs, moves, `formatClock` time); `submitMiniGameScore` called with `("match_pairs", 7, 6)`.
  - `it("Again shuffles a new round in place")`.
  - `it("leaving during the look or a miss changes nothing")`: unmount during the look and, in a second render, during the 800 ms of a miss: `vi.getTimerCount()` is 0 each time; advance 5 s: `submitMiniGameScore` not called.
  - `it("cards side by side share one height, and a long meaning wraps inside its card")`: the grid has `auto-rows-fr`, each card `h-full` and `[overflow-wrap:anywhere]`, and no `aspect-` class.
  - `it("Escape leaves to the mini-games")`; `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.matchPairs`).

  `ListeningChallenge.test.jsx` (`generateTTS` resolving `{ data: { audio_url: "/media/w.mp3" } }`):
  - `it("is an exercise on the sky in focus")` (`mini-games/listening-challenge`, `<ListeningChallenge />`).
  - `it("plays the word when a round starts; the field takes focus")`: one `Audio` with `src` `/media/w.mp3` played; the textbox (`en.miniGames.listening.fieldLabel`, `lang="fr"`) has focus.
  - `it("Listen plays again, and is aria-disabled while playing")`; `it("counts the plays")`.
  - `it("a hint shows the first letter, then the first and last")` (`listeningHint`), at most two.
  - `it("checks the word with or without its article, accents aside")`: `ecole` for `l'école` is Right; the field goes, focus on the card.
  - `it("a wrong word is struck through with the word beside it")`; `it("Enter continues once")`.
  - `it("one check however fast Enter is pressed")`.
  - `it("leaving stops the sound")`: unmount: the last `Audio`'s `pause` called; a TTS answer after unmount plays nothing.
  - `it("ends with each word, the guess and the hints used")`.
  - `it("Again starts a new round in place")`: the clip of the new round's first word plays; the field has focus (not the card).
  - `it("speaks French with tu, with the same keys")` (`keyPaths` on `miniGames.listening`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/MatchPairs.test.jsx src/pages/__tests__/ListeningChallenge.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Move `MatchPairs` onto the pattern.** `useMiniGame` with one item, the card set: `load` = `getRandomWords(count, { singleWord: true }).then((ws) => ws.length < count ? [] : [buildPairCards(ws, count)])`, `min: 1`. `GameShell` (`done` = pairs found, `total` = pairs). The card holds: a status line (the look's countdown via `useCountdown`, then the moves and `formatClock(elapsed)`), a `grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-4` of card buttons (glass, `h-full min-h-24`, at least 44 px wide, the text `[overflow-wrap:anywhere]`, no `aspect-` class, so a long meaning grows its row and every card in it, Global "tiles side by side share one height"; the flip turns an inner element): face down a drawn mark and the name `miniGames.matchPairs.faceDown` with its place; face up the word (`lang` `fr` or `en`), a small "FR" / "EN" label in text, matched with `CheckIcon` and `text-ok` and the word `miniGames.matchPairs.matched` for screen readers. The flip keeps its 3D turn with `motion-reduce:` showing the face at once. Turned and matched cards are `aria-disabled` with a handler guard; the 800 ms miss timer and the lock in refs, cleared on unmount and Again. A polite status line announces each match or miss. On the last pair: `finish(pairScore(count, moves))`. The end: `GameResults` with `summary` = `miniGames.matchPairs.summary` and `extra` = a list (`aria-label` `miniGames.results`) of each pair, French (`lang="fr"`) and English.

- [ ] **Step 4: Move `ListeningChallenge` onto the pattern.** `game: "listening_challenge"`, `load` mapping `target: stripArticle(french)`, `min: 3`. The card is labelled by `miniGames.listening.prompt`; a round glass Listen button (80 px, `PlayIcon` drawn `mono`, the name `miniGames.listening.listen` or `.playing`, `aria-disabled` while playing); the play count line; the hint line and its button; a form with `Input` (`autoFocus`, `lang="fr"`, `autoComplete="off"`, `autoCorrect="off"`, `spellCheck={false}`) and Check (`EXERCISE_ACTION.primary`, a `checkingRef` guard). The clip plays when a round starts (as today); the current `Audio` is in a ref, paused on the next round, on Again and on unmount; a TTS answer that comes after either is dropped. After Check: `heardRight`, the field is replaced by `ExerciseFeedback` (`given` = the guess, `expected` = `french`, `lang="fr"`), Next, focus on the card; Enter continues once. After Next and after Again the new field takes focus (`autoFocus`), not the card. The end lists each word, the guess when wrong and `miniGames.listening.hintsUsed` when hints were used. Delete `useScoreSubmitErrorToast.js` (grep shows no user).

- [ ] **Step 5: Routes, copy, frame.** Two `<Surface sky focus>` route lines. Keys. Frame `{ id: "practice2-match-pairs", route: "/mini-games/match-pairs", learner: "fr" }` and its kit name.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/pages/__tests__/MatchPairs.test.jsx src/pages/__tests__/ListeningChallenge.test.jsx src/kit src/__tests__`, then `npm test -- --maxWorkers=2`, `npm run lint`, `npm run kit:build`, and `grep -n "window.location.reload" src/pages/{MiniGames,WordScramble,MissingLetter,SpeedRound,GenderSnap,MatchPairs,ListeningChallenge,ExamPrepHub,ExamSection,ExamExercise}.jsx` (no output; `Settings.jsx` keeps its own reload, which is not this project's).
Expected: all PASS.

- [ ] **Step 7: Screenshots.** Shots for `practice2-match-pairs=/mini-games/match-pairs`; check the long English meaning wraps inside its card at 320 px.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/MatchPairs.jsx frontend/src/pages/ListeningChallenge.jsx frontend/src/pages/__tests__/MatchPairs.test.jsx frontend/src/pages/__tests__/ListeningChallenge.test.jsx frontend/src/hooks frontend/src/App.jsx frontend/src/locales frontend/src/kit
git commit -m "feat(games): match pairs and listening on the Exercise pattern; all six games on useMiniGame (part of #107)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Exam prep and Exam section on the Library pattern, `Tile` `lang`

**Files:**
- Modify: `frontend/src/components/patterns/library/Tile.jsx` (optional `lang`)
- Test: `frontend/src/components/patterns/library/__tests__/library.test.jsx` (one test added)
- Modify: `frontend/src/pages/ExamPrepHub.jsx`, `frontend/src/pages/ExamSection.jsx`
- Create: `frontend/src/pages/__tests__/ExamPrepHub.test.jsx`, `frontend/src/pages/__tests__/ExamSection.test.jsx`
- Modify: `frontend/src/App.jsx` (two route lines), locales (`examPrep.hub.*`, `examPrep.section.*`, `examPrep.sections.*`), `frontend/src/kit/fixtures/practice2.js`, `frontend/src/kit/places/practice2.js`, locales (`kit.screens.practice2-exam-prep`, `kit.screens.practice2-exam-section`), `frontend/src/kit/__tests__/kit.test.jsx` (one test added)

**Interfaces:**
- Consumes: `keyPaths` (Task 4); the Library pieces, `LIBRARY_SKY_LINK`, `useRetryFocus`, `PageState`, `Button`, `ComingSoonBadge`, `isAvailable("exam_prep", lang)`; `getExamHub`, `getExamExercises`, `startExamSession`.
- Produces: `Tile({ title, status, progress, to, lang })`: `lang` (optional) is set on the title, for a title in another language than the UI's. Without it the tile is exactly as today. The section page's address carries the level: `/exam-prep/<section>?level=<A1..C2>` (default `A1`), which Task 9's way back uses.

- [ ] **Step 1: Write the failing tests.**
  - `library.test.jsx`, `describe("Tile")`: `it("can mark its title's language")`: `lang="fr"` on the title span; without it no `lang`.
  - `ExamPrepHub.test.jsx` (mocks `../../api/examPrep`, `AuthContext`):
    - `it("is a library on the sky")`: `shellRoute("exam-prep")` is `{ element: "<Surface sky><ExamPrepHub /></Surface>", inGroup: false }`.
    - `it("shows the four sections as tiles, each a link to its section")`: a list `en.examPrep.hub.sectionsLabel` with four links (`/exam-prep/CO`, `CE`, `EE`, `EO`), each title French with `lang="fr"` and a status naming the skill in the UI language, the exercises, the sessions completed and the estimated level or `en.examPrep.hub.notStarted`; a tile's bar is the level's place out of six (0 when not started).
    - `it("explains the TEF and the TCF and the CEFR levels, with no en dash")`: two glass panels named `TEF` and `TCF` (headings), a `dl` each; six CEFR levels; `document.body.textContent` has no U+2013 or U+2014; the scoring reads `en.examPrep.hub.tef.scoringValue` ("Out of 900 per skill, NCLC 1 to 12").
    - `it("a hub that cannot load shows an error with Retry; after a Retry that works, focus is on the title")` (today a failure showed nothing).
    - `it("for a learner of English, the sections and the facts are dimmed under Coming soon")`.
    - `it("speaks French with tu, with the same keys")` (`keyPaths` on `examPrep`, the whole namespace).
  - `ExamSection.test.jsx` (mocks `../../api/examPrep`; a `Routes` probe for the location):
    - `it("is a library on the sky")` (`exam-prep/:section`, `<ExamSection />`).
    - `it("names the section, its skill and leads back to Exam prep")`: h1 "Compréhension écrite" with `lang="fr"`; the eyebrow link to `/exam-prep`.
    - `it("chooses the level with chips, A1 first; the level is kept in the address")`: the group `en.examPrep.section.level` with six chips, A1 pressed; B1 calls `getExamExercises("CE", "B1")` and the probe reads `?level=B1` (replace); at `/exam-prep/CE?level=B2` B2 is pressed from the start.
    - `it("lists the exercises with their questions and time")`: an `ol` `en.examPrep.section.exercises`; "3 questions · about 5 min".
    - `it("Start stores the session and goes to it")`: at `/exam-prep/CE?level=B1`, `startExamSession("CE", "B1", "practice")`; `sessionStorage["exam_session_41"]` set; the probe `/exam-prep/CE/41`.
    - `it("Start pressed twice starts one session; while starting it keeps focus")`: pending start; two clicks: one call; the button has `aria-disabled="true"`, no `disabled`, label `en.examPrep.section.starting`, focus on it.
    - `it("a start that fails says why, on glass, and Start works again")`: `role="alert"` with the server's `detail`.
    - `it("leaving while starting goes nowhere")`: at `/exam-prep/CE?level=B1`, Start with the start pending; leave by the eyebrow link (the router stays mounted); resolve: the probe still reads `/exam-prep` and `sessionStorage.getItem("exam_session_41")` is null. (Not `unmount()`: that removes the probe too, and the test could not fail.)
    - `it("no exercises at a level says so")`; `it("exercises that cannot load show an error with Retry")`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/components/patterns/library src/pages/__tests__/ExamPrepHub.test.jsx src/pages/__tests__/ExamSection.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Implement `Tile` `lang`** and update its comment.

- [ ] **Step 4: Move `ExamPrepHub` onto the pattern.** `LIBRARY_PAGE` > `LibraryHeader` (`eyebrow` `examPrep.hub.eyebrow` "TEF and TCF exam prep", `title` `examPrep.hub.title`, `line` `examPrep.hub.line`, `titleRef`) > loading `PageState kind="loading"`; error `PageState kind="error"` with `onRetry` (an `attempt` state in the effect) and `messageRef`; then `TileGrid` of four `Tile`s (`title` = `examPrep.sections.<code>.name`, `lang="fr"`, `status` = `examPrep.hub.tileStatus` with the skill, counts and level, `progress` = (index of the level + 1) / 6 or 0, `to`). Below, an `h2` on the sky (`examPrep.hub.aboutTitle`, `text-fg`) and its line, then two glass panels (`glass rounded-panel p-5 h-full`) in `grid gap-4 lg:grid-cols-2 lg:auto-rows-fr`, each an `h3` (`TEF`, `TCF`), its full name (`lang="fr"`), the issuer, the paragraph and a `dl` of four facts, all copy through `t()` with no en dash ("NCLC 1 to 12", "A1 to C2"). Then the CEFR primer: an `h2` and six small glass panels in `grid grid-cols-2 auto-rows-fr gap-2 sm:grid-cols-3 lg:grid-cols-6`. For a learner of English, everything under the header is wrapped in `ComingSoonBadge available={false}` as today. No `PageHeader`, `SkeletonCard`, gradients, `staggerDelay`.

- [ ] **Step 5: Move `ExamSection` onto the pattern.** `LIBRARY_PAGE` > `LibraryHeader` (`eyebrow` = a `Link` to `/exam-prep` named `examPrep.section.back`, `LIBRARY_SKY_LINK`; `title` = `<span lang="fr">` the section's French name, or the code for an unknown one, as today; `line` = `examPrep.sections.<code>.line`; `filters` = the six levels, label `examPrep.section.level`, value from `?level=`, `onChange` writes it with `replace: true`; `titleRef`). Body: loading, error with Retry (`useRetryFocus`), empty (`examPrep.section.empty` with the level), or an `ol` (`aria-label` `examPrep.section.exercises`, `space-y-2`) of glass rows (`glass rounded-lg p-4 flex items-center gap-3`: the number, the title (`lang="fr"`), `examPrep.section.meta` with the questions and minutes, the level) and a full-width-on-phone `Button` Start (`examPrep.section.start` with the count). Start: a `startingRef` guard, `aria-disabled` while starting with `examPrep.section.starting`; a mounted ref so a start that settles after leaving neither stores nor navigates; a failure is `PageState kind="error"` (on the sky it draws its own glass) with the server's `detail` or `examPrep.section.startError`, above the button. Same `sessionStorage` key and route as today.

- [ ] **Step 6: Routes, fixtures, frames.** `exam-prep` and `exam-prep/:section` leave the column group as `<Surface sky>` lines beside the library routes. Fixtures: `get /exam-prep/hub/` (four sections: CE estimated B1 with 2 sessions, CO A2, EE and EO not started), `get /exam-prep/exercises/` (three made-up CE exercises at `params.level`, one with a long title), `post /exam-prep/sessions/start/` (answers `examSession.json`). Frames `{ id: "practice2-exam-prep", route: "/exam-prep", learner: "fr" }`, `{ id: "practice2-exam-section", route: "/exam-prep/CE?level=B1", learner: "fr" }` and their kit names; a kit test `it("the exam section frame lists its exercises on the fixtures")`.

- [ ] **Step 7: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/components/patterns/library src/pages/__tests__/ExamPrepHub.test.jsx src/pages/__tests__/ExamSection.test.jsx src/kit src/__tests__ src/components/shell`, then `npm test -- --maxWorkers=2`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 8: Screenshots.** Shots for `practice2-exam-prep=/exam-prep` and `practice2-exam-section=/exam-prep/CE?level=B1`; check the TEF and TCF panels share a height side by side and keep their own on a phone, and the six level chips scroll sideways at 320 px.

- [ ] **Step 9: Commit**

```bash
git add frontend/src/components/patterns/library frontend/src/pages/ExamPrepHub.jsx frontend/src/pages/ExamSection.jsx frontend/src/pages/__tests__/ExamPrepHub.test.jsx frontend/src/pages/__tests__/ExamSection.test.jsx frontend/src/App.jsx frontend/src/locales frontend/src/kit
git commit -m "feat(exam): exam prep and its sections on the Library pattern; the level in the address; Tile takes a title language" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Exam exercise on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/ExamExercise.jsx`
- Create: `frontend/src/pages/__tests__/ExamExercise.test.jsx`
- Modify: `frontend/src/api/examPrep.js` (`pollExamGrading` takes an optional `signal`); Create: `frontend/src/api/__tests__/examPrep.test.jsx` (`.jsx`: vitest collects only `src/**/*.test.jsx`, and `test:unit` does not glob `src/api`, so a `.test.js` here would never run)
- Modify: `frontend/src/hooks/useVoiceRecorder.js` (stops on unmount); Create: `frontend/src/hooks/__tests__/useVoiceRecorder.test.jsx`
- Modify: `frontend/src/App.jsx` (one route line), locales (`examPrep.exercise.*`)

**Interfaces:**
- Consumes: `keyPaths` (Task 4); the Exercise pieces, `AnswerButtons` (`busy`), `ExerciseEnd` (`summary`, `action`), `StruckAnswer`, `Expandable` (by height), `Textarea`, `resolveMediaUrl`, `generateTTS`, `transcribeAudio`, `submitExamResponse`, `completeExamSession`, `startExamSession`; the section page's `?level=` (Task 8).
- Produces: `pollExamGrading(responseId, { timeoutMs = 60000, signal } = {})`: when `signal` aborts, the loop stops before its next request and rejects with `ExamGradingPollError("aborted", ...)`; without `signal` nothing changes. `useVoiceRecorder()`: on unmount a recording recorder is stopped without resolving a blob and every track stops; the returned functions are unchanged (Assistant and `SpeakItem` keep working).

- [ ] **Step 1: Write the failing tests.**
  - `examPrep.test.jsx` mocks `../client`: `it("stops polling when its signal aborts")`: `get` resolves `{ data: { status: "pending" } }`; abort after the first call; rejects with `code` `"aborted"`; `get` called once. `it("without a signal polls as before")`.
  - `useVoiceRecorder.test.jsx`: stubs `getUserMedia` and `MediaRecorder` (as Practice 1's Pronunciation test): `it("leaving while recording stops the recorder and the microphone")`: start, unmount: the recorder's `stop` and the track's `stop` called.
  - `ExamExercise.test.jsx` mocks `../../api/examPrep` (keeping `ExamGradingPollError` real), `../../api/media`, `../../contexts/ToastContext`, `../../hooks/useVoiceRecorder`; seeds `sessionStorage["exam_session_41"]` per test (CE from `kit/fixtures/examSession.json`; EE with two writing exercises; EO with one speaking exercise; CO with one passage and `audio_url`); route `/exam-prep/:section/:sessionId` with a probe.
    - `it("is an exercise on the sky in focus")`: `shellRoute("exam-prep/:section/:sessionId")` is `{ element: "<Surface sky focus><ExamExercise /></Surface>", inGroup: false }`.
    - `it("shows the passage, then each question with its choices; key 1 answers")`: a region `en.examPrep.exercise.passage` with `lang="fr"` and `tabindex="0"`; the card named by the question; `keyboard("1")` calls `submitExamResponse("41", <exercise id>, 0, <first option>)`; Right shows; the card has focus; the bar `"1 of 3"`; Leave `href` `/exam-prep/CE?level=B1`.
    - `it("one answer however fast the choices are pressed")`: pending submit, `keyboard("12")`: one call; the choices are `aria-disabled` while it is on its way.
    - `it("a wrong answer is struck through with the right one and the why")`.
    - `it("Enter continues once")`.
    - `it("an answer that cannot be sent says so in the card and the choices work again")` (today the whole page gave way).
    - `it("listening: Listen plays the passage and stops when leaving")` (CO): one `Audio` with the resolved `audio_url`; `aria-disabled` while playing; unmount pauses it.
    - `it("writing: the field takes focus, counts words, and Submit grades once")` (EE): the textbox (`en.examPrep.exercise.writeLabel`) has focus; "3 of 120 words"; Submit twice: one `submitExamResponse`; `pollExamGrading` resolving `{ status: "done", grading: { score: 14, max_score: 20, grammar_score: 4, vocabulary_score: null, errors: [{ original: "je suis allé", corrected: "je suis allée", explanation: "Accord." }], corrected_text: "..." } }`: "14 of 20", the missing vocabulary score reads `en.examPrep.exercise.notScored` (no dash), the correction is a struck pair; the bar counts this exercise as one step (`"1 of 2"`).
    - `it("leaving while grading stops the poll and changes nothing")`: unmount while `pollExamGrading` is pending: its `signal` is aborted; resolving later sets nothing (no `console.error`).
    - `it("speaking: record, stop, then the transcript is graded; a refused microphone says so in the card")` (EO).
    - `it("a speaking grade that fails offers Retry with the same recording")`.
    - `it("ends with the score, the level and the XP; Again starts a new session at the same level")`: `completeExamSession` resolves `{ percentage: 75, cefr_estimate: "B1", xp_earned: 20 }`; the end's `summary` shows "75%", "B1", "+20 XP"; for CE, after two right of three, `en.examPrep.exercise.questionsRight` "2 of 3 questions right"; the way back `en.examPrep.exercise.backToSection` to `/exam-prep/CE?level=B1`; the action link to `/exam-prep`; Again calls `startExamSession("CE", "B1", "practice")`, stores `exam_session_42`, the probe reads `/exam-prep/CE/42` and the new card has focus.
    - `it("a session that cannot be completed shows an error with Retry, which completes again")`.
    - `it("with no stored session, says so and leads back to the section")`: `en.examPrep.exercise.expired`; a link to `/exam-prep/CE`; no request.
    - `it("speaks French with tu, with the same keys")` (`keyPaths` on `examPrep`, Task 4): the French placeholder has no "vous", "votre" or "Écrivez".

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run --maxWorkers=2 src/api src/hooks src/pages/__tests__/ExamExercise.test.jsx`
Expected: FAIL, with `src/api/__tests__/examPrep.test.jsx` listed among the files run.

- [ ] **Step 3: Implement the `signal` and the recorder's cleanup** as in Interfaces.

- [ ] **Step 4: Move `ExamExercise` onto the pattern.** `ExamExercise` reads `section` and `sessionId` and renders `ExamRound key={sessionId}`, so Again's new session starts clean. Keep every call, the `sessionStorage` hand-off, the CO audio rule (the backend's `audio_url`, else TTS of the passage, TTS failure non-fatal), `transcribeAndGrade` with its kept blob, and the XP toast. Steps: each CE/CO question is one step, each EE/EO exercise is one step; the bar: title `examPrep.sections.<code>.name` (`lang="fr"`), `done` = steps answered, `total` = steps, `backTo` `/exam-prep/${section}?level=${cefr_level}`. One card per step, labelled by the question (CE/CO) or the exercise's title (EE/EO), a quiet first line with the exercise's title, level and place. CE: the passage in a `max-h-48 overflow-y-auto` block, `tabIndex={0}`, `role="region"`, `aria-label` `examPrep.exercise.passage`, `lang="fr"`, `GLASS_FOCUS`. CO: a Listen button (`EXERCISE_ACTION.secondary`, `PlayIcon` drawn `mono`), `aria-disabled` while the audio is prepared or playing; the current `Audio` in a ref, paused on the next exercise and on unmount. CE/CO choices: `AnswerButtons` (`tone` neutral, `label` `examPrep.exercise.choices`, `busy` while the answer is on its way, `disabled` once answered), an `answeringRef` guard; a failed answer shows a `role="alert"` line in the card and releases the guard. After an answer: `ExerciseFeedback` keyed by step (`given` = the chosen option, `expected` = `correct_answer`, `why` = `explanation`, `lang="fr"`), Continue (`examPrep.exercise.continue`, `.nextExercise` or `.seeResults`), `focusExerciseCard()`; Enter and Space continue once (`useExerciseKeys`). EE: the prompt (`lang="fr"`) and its English line, `Textarea` (`autoFocus`, label `examPrep.exercise.writeLabel`, placeholder `examPrep.exercise.writePlaceholder` with "tu"), the word count (`examPrep.exercise.words` with or without the limit), Submit (`aria-disabled` while empty or grading, a `gradingRef` guard, a status line `examPrep.exercise.grading`). EO: the prompt, the target duration, the record button toggling start and stop (its label in words), `examPrep.exercise.analysing` while busy, the retry line and Retry with the kept blob; a refused microphone is a line in the card. Grading results (EE and EO): `examPrep.exercise.score` ("14 of 20") large, the five criteria as a `dl` in `grid grid-cols-2 gap-2 sm:grid-cols-5` (a missing one reads `examPrep.exercise.notScored`), the feedback (`lang="en"`), the corrections as `StruckAnswer` pairs with their explanation, the corrected text in an `Expandable` by height (`moreLabel` `examPrep.exercise.showCorrected`), "What we heard" for EO; then Continue. Every grading request gets an `AbortController` whose `signal` goes to `pollExamGrading`; unmount aborts it; a mounted ref drops anything that settles later. The end: `ExerciseEnd` with `right`, `total` and `review` from the CE/CO answers, `summary` = the percentage, `examPrep.exercise.level` with `cefr_estimate` when there is one, and the XP; `children` = `examPrep.exercise.questionsRight` for CE/CO only; `onAgain` = start a new practice session at the stored `section` and `cefr_level`, store it, `navigate` to it (a failure: `PageState kind="error" on="panel"` with Retry); `backTo` the section with its level, `backLabel` `examPrep.exercise.backToSection`; `action` a `Link` to `/exam-prep` (`EXERCISE_ACTION.secondary`, `examPrep.exercise.backToHub`). No stored session: a card with `PageState kind="empty" on="panel"` (`examPrep.exercise.expired`, a link to the section). A failed completion: `PageState kind="error" on="panel"` with Retry. No `TriumphHero`, no confetti, no count-up.

- [ ] **Step 5: Route and copy.** `exam-prep/:section/:sessionId` leaves the column group as `<Surface sky focus><ExamExercise /></Surface>`. Add the keys.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run --maxWorkers=2 src/api src/hooks src/pages/__tests__/ExamExercise.test.jsx src/pages/__tests__/Assistant.test.jsx src/components/core src/__tests__`, then `npm test -- --maxWorkers=2`, `npm run lint`.
Expected: all PASS (Assistant and `SpeakItem` keep their recorder).

- [ ] **Step 7: Screenshots.** Shots for `practice2-exam-exercise=/exam-prep/CE/41` (the script seeds the session); check the passage scrolls in its own box and the options wrap at 320 px.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/ExamExercise.jsx frontend/src/pages/__tests__/ExamExercise.test.jsx frontend/src/api frontend/src/hooks frontend/src/App.jsx frontend/src/locales
git commit -m "feat(exam): the exam exercise on the Exercise pattern; grading and recording stop on leaving, Again in place" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The empty column group, the last dashes, the docs, the final gate and the PR text

**Files:**
- Modify: `frontend/src/App.jsx` (the now empty column group and its comment, the `ColumnPage` import); Delete: `frontend/src/components/ColumnPage.jsx`
- Modify: `frontend/src/components/shell/__tests__/Surface.test.jsx` (its column-group test is replaced), `frontend/src/test/routeTable.js` (its comment only)
- Modify: `frontend/src/pages/Topics.jsx` (`"C1-C2"`), `frontend/src/pages/__tests__/Topics.test.jsx` (lines 69, 78, 79 and 94, selectors; line 90, a test title), `frontend/src/locales/en.json`, `fr.json` (`settings.games.rows.match_pairs_count.hint`, the en dash at line 513)
- Modify: `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`, `docs/wiki/Mini-Games.md`, `docs/wiki/Exam-Prep.md`, `docs/wiki/Practice-and-Quizzes.md` (only where they describe these pages' old look or `ColumnPage`)

**Interfaces:**
- Consumes: everything above.
- Produces: the PR text (in the final report, not in a file).

- [ ] **Step 1: Remove the empty group.** `grep -n "ColumnPage" -r frontend/src` shows `App.jsx`, the component and `components/shell/__tests__/Surface.test.jsx` (its column-group test); delete the group's two lines, the import, `ColumnPage.jsx`, and correct the routes' comment ("The rest keep the padded column..." goes; the comment at the top of the shell routes says every page declares a sky surface). In `Surface.test.jsx`, replace `it("the column group is a plain Surface around ColumnPage")` (it would skip for ever, asserting nothing) with `it("no route uses a column group")`: `expect(shellRoutes().some((r) => r.path === "(group)")).toBe(false)`; the PR lists it as a changed test. Drop the column group from `src/test/routeTable.js`'s comment (the `inGroup` field stays, always false). `App.routes.test.jsx` is unchanged. After this step the grep shows nothing.

- [ ] **Step 2: The last dashes.** `Topics.jsx`'s chip label (C1, an en dash, C2) becomes `"C1-C2"` (hyphen-minus); `Topics.test.jsx` follows: lines 69, 78, 79 and 94 are selectors (changes to list), line 90 is the test's title. The locale hint becomes "French and English pairs to match (more is harder)" / "Paires français et anglais à associer (plus il y en a, plus c'est dur)".

Run (repo root): `perl -CSD -ne 'print "$ARGV:$.:$_" if /[\x{2013}\x{2014}]/; close ARGV if eof' $(git ls-files frontend/src docs/specs/design-system.md docs/wiki docs/superpowers/plans/2026-12-18-place-practice2.md)`
Expected: no output.

- [ ] **Step 3: Update `docs/specs/design-system.md`.**
  - "The map the place projects follow", row Practice: mark **Word scramble**, **Match pairs**, **Gender snap**, **Speed round**, **Missing letter**, **Listening challenge**, **Exam exercise**, **Mini-games**, **Exam prep**, **Exam section** done (the row then lists every page done).
  - "The patterns" table: `AnswerButtons` `busy`, `ExerciseEnd` `summary`, `Tile` `lang`, each with one line.
  - DS-11: no route uses the column group or `ColumnPage` any more; the sheet surface (plain `Surface`) has no page.
  - The other sentences that describe the group or `ColumnPage`: the shell paragraph ("the routes under the pathless `<Route element={<ColumnPage />}>` group sit in a `max-w-7xl` container", about line 306), the surfaces table row for `<Surface sky>` ("no `ColumnPage`", about line 486), the route-test paragraph ("says whether it is in the column group", about line 537) and the `Surface.test.jsx` paragraph (about line 546, now "no route uses a column group").
  - "Rules every pattern page follows": the mini-games share `components/games` (`useMiniGame`, `GameShell`, `GameResults`, `GameTimer`, `useCountdown`): a new game uses them; a busy focused button is `aria-disabled`; timers, audio and polls stop on unmount.
  - The kit sentence: the Places group holds the Practice 2 frames (the six `practice2-` ids).
- [ ] **Step 4: Update the wiki** pages under Files, only the sentences about these pages' old look, the hook, `ColumnPage` or the reload on "Play again".

- [ ] **Step 5: The full gate**

Run in `frontend/`: `npm test -- --maxWorkers=2`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`.
Expected: every command exits 0. A failure is fixed in the task that owns the code, with its own commit.

- [ ] **Step 6: The final screenshots.** One run for all frames: `practice2-mini-games=/mini-games`, `practice2-word-scramble=/mini-games/word-scramble`, `practice2-match-pairs=/mini-games/match-pairs`, `practice2-gender-snap=/mini-games/gender-snap`, `practice2-exam-prep=/exam-prep`, `practice2-exam-section=/exam-prep/CE?level=B1`, `practice2-exam-exercise=/exam-prep/CE/41`. Check each as in Shared tooling.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/App.jsx frontend/src/components frontend/src/test/routeTable.js frontend/src/pages/Topics.jsx frontend/src/pages/__tests__/Topics.test.jsx frontend/src/locales docs/specs/design-system.md docs/wiki
git commit -m "docs(design-system): Practice 2 pages on their patterns; the column group is gone; no en dashes left" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 8: Write the PR text** (in the final report; do not push or open it): the ten pages and their surfaces; "Part of #107" (what is done, and the one item left: the chat widgets drawing the pages' boards), "Part of #110" (the Speed round score and the timer updaters), "Part of #113" (the Word scramble tiles); the three optional pattern props (`AnswerButtons` `busy`, `ExerciseEnd` `summary`, `Tile` `lang`), each leaving existing uses unchanged (spec section 3); the shared `components/games` and `lib/text.js`, `lib/media.js`, `lib/games.js`; every changed test selector (Task 10 Step 2's `Topics.test.jsx` lines 69, 78, 79 and 94, and any Task 1 reports) and changed test (`Surface.test.jsx`'s column-group test, now "no route uses a column group"); `src/test/localeKeys.js`, the one recursive key list the new tests share (the seven older copies stay, a later cleanup); the behaviour changes that are fixes (one answer per item, the real score on time out, timers, sound, the microphone and the grading poll stop on leaving, Missing letter types on a phone, errors with Retry where a page used to stick or go blank, the exam's bar counts writing and speaking steps, the level kept in the section's address); one intended copy change outside this project's pages: Settings' memory list and Progress' recent activity now say relative times in one voice (`formatRelative`: "5 minutes ago" for "5m ago", a short date after a week); "Again" starts a new round in place on every game and on the exam; the owner's answers to the five questions; the spec's exam timer line (Owner question 3); the screenshot folder `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice2-shots/`. Before it merges, the branch takes main in with a merge (never a force push), keeping both sides of any conflict in `App.jsx`, the locale files, `ROUTES` and `PLACE_SCREENS`.
