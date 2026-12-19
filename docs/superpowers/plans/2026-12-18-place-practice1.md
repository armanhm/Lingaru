# Place project Practice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move nine Practice pages onto their page pattern and onto the sky: seven Exercise pages (Dictation, Pronunciation, Conjugation, Grammar drill, Quiz, Random quiz, Today's review), one Reading page (Grammar topic) and one Library page (Grammar library), losing no behaviour.

**Architecture:** Each page keeps its state, data calls, handlers and keys; only its markup moves into the pattern's pieces (`components/patterns/exercise`, `reading`, `library`, `PageState`, `Expandable`), and its route line in `App.jsx` declares its surface (`<Surface sky focus>` for an exercise, `<Surface sky>` for reading and library). Three patterns gain one optional prop each, leaving every existing use unchanged. Hard-coded English copy on these pages moves into the page's own locale namespace, in English and in French with "tu".

**Tech Stack:** React 19, React Router 7, Vite 8, Tailwind 4, i18next, Vitest + Testing Library, Playwright (already a dev dependency, used only for kit screenshots).

**Spec:** `docs/superpowers/specs/2026-12-18-place-projects-design.md` (this plan is section 4, row "Practice 1"). The pattern rules it builds on: `docs/specs/design-system.md`, "Page patterns". The pilots to copy from: `frontend/src/pages/SRSReview.jsx` (Exercise), `frontend/src/pages/NewsArticle.jsx` (Reading), `frontend/src/pages/GrammarHub.jsx` (Library).

All paths below are relative to the worktree `/Users/arman/PycharmProjects/Lingaru/.claude/worktrees/pl-practice1` (branch `place/practice1`). Every command runs in `frontend/` unless it says otherwise. `frontend/node_modules` is a symlink: keep it, never reinstall over it. Do not push.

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

From the spec, section 4, and the pattern rules (apply to every task):

- Existing tests are the contract: they keep their meaning, and every changed selector is listed in the task and, at the end, in the pull request text (Task 7 collects them).
- Loading, empty and error states are `PageState` (`components/patterns`), never written by hand; a page that can load again passes `onRetry` and keeps `useRetryFocus`.
- Exercise pages: the bar (`ExerciseBar`) shows in every state, so Leave is always there; one `ExerciseCard` per page; after a step that removes the control that had focus (an answer, a Next, the end, a Retry, a new round) the page calls `focusExerciseCard()`, never on first load; a step that shows a new text answer field lets that field take focus instead (`autoFocus`, as today). Keys go through `useExerciseKeys`; the bar owns Escape, `AnswerButtons` own the digits, the page owns the rest. A page's "Again" is `ExerciseEnd`'s button calling the page's `onAgain`, which remounts the round with a new key and asks for its items anew; nothing depends on the address.
- Text straight on the sky uses `fg` and `link-sky` only; muted tokens only on glass and the sheet. Focus rings on glass and the sky are `GLASS_FOCUS`; on the reading sheet `READING_FOCUS`.
- Every visible string goes through `t()`; English and French keep identical keys; French says "tu". New keys: `practice.dictation.*`, `practice.pronunciation.*`, `practice.conjugation.*`, `practice.quiz.*`, `grammar.drill.*`, `grammar.library.*`, `grammar.topic.*`, `review.*`. Reuse `common.*` and `exercise.*` where the words already exist (`common.backToPractice`, `common.comingSoonForEnglish`, `common.askAssistantInstead`, `common.retry`, `exercise.feedback.*`).
- `cx` does not merge Tailwind classes: never pass a class to a pattern piece that fights one it already has (for example `text-left` to `ExerciseCard`); wrap the content in an inner element instead.
- No comment or string may contain U+2014 or U+2013. Check before each commit: `grep -rnP "\x{2014}|\x{2013}" <changed files>` prints nothing.
- Commit messages are Conventional Commits and end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

The full gate, run where a task says "the full gate" (in `frontend/`): `npm test`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`. Each must exit 0.

## Review Focus

1. **Leaving an exercise mid-sound.** A learner who presses Escape or Leave while Dictation's clip plays or while Pronunciation records expects the sound to stop and the microphone to switch off. Today neither page cleans up on unmount. Pinned by Task 2's "stops the clip when leaving" and "leaving while recording turns the microphone off".
2. **A double press on Check.** Pressing Enter twice or double-clicking Check before the answer comes back must send one answer and record one result (Conjugation today records two). Pinned by Task 1's and Task 2's "sends one answer however fast Check is pressed twice".
3. **Enter after an answer.** In Quiz and Grammar drill, Enter (or Space) continues once after the feedback shows; Enter in a text field checks the answer and never also skips the feedback; a held key does nothing more. Pinned by Task 3's and Task 4's "Enter continues once" tests.
4. **A drill with no stored session.** Grammar drill reads its items from `sessionStorage`; a reload in a new tab or after the browser cleared it must show a calm way back, not a spinner forever. Pinned by Task 4's "with no stored session" test.
5. **Long French text at 320 px.** Long answer options, verb and tense names and topic titles wrap inside the card or tile and nothing scrolls sideways. Pinned by each kit task's 320 px screenshot check (the screenshot script also shoots at 320).

---

## Shared tooling (used by Tasks 1 and 3 to 7)

**The screenshot script.** Task 1 writes it once, outside the repo, at `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice1-shoot.mjs`; later tasks run it. It shoots each kit frame at 1280 x 800, 390 x 844 and 320 x 640, by day and at night, in English and in French, into `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice1-shots/<id>-<width>-<phase>-<lang>.png`.

```js
// Run from frontend/: node <this file> <port> <id>=<route> [<id>=<route> ...]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(process.cwd() + "/");
const { chromium } = require("@playwright/test");
const OUT = "/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice1-shots";
const [port, ...frames] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
for (const pair of frames) {
  const [id, route] = pair.split(/=(.*)/s);
  for (const [w, h] of [[1280, 800], [390, 844], [320, 640]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    for (const phase of ["day", "night"]) for (const lang of ["en", "fr"]) {
      const q = new URLSearchParams({ frame: route, learner: "fr", phase, weather: "clear", theme: "sky", lang });
      await page.goto(`http://localhost:${port}/kit.html?${q}`);
      await page.getByRole("main").waitFor();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${id}-${w}-${phase}-${lang}.png`, fullPage: true });
    }
    await page.close();
  }
}
await browser.close();
```

**Taking shots.** Start the kit in the background: `npx vite --config vite.kit.config.mjs --port 5191 --strictPort` (if 5191 is taken, pick another free port; never 5181, the owner's). Run `node /private/tmp/claude-501/s/949500280503/scratchpad/pl-practice1-shoot.mjs 5191 <id>=<route>`. If Playwright says the browser is missing, run `npx playwright install chromium` once. Stop the kit server you started, by its process id. Open every new shot and check: the page sits on the sky with no page sheet behind it; an exercise page shows its bar and no header or glass menu; text is legible by day and at night; at 320 px nothing is cut off and there is no sideways scroll; no emoji. Fix what fails before committing.

**Kit frames and fixtures.** This project's fixtures live in `frontend/src/kit/fixtures/practice1.js` (export `practice1Routes`, same shape as `learningRoutes`), spread at the end of `ROUTES` in `frontend/src/kit/fixtures/index.js`. Its frames are appended to `PATTERN_SCREENS` in `frontend/src/kit/kitState.js`, after the five pilots, ids prefixed `practice1-`. All fixture data is made up.

---

### Task 1: Conjugation and Random quiz on the Exercise pattern, `ExerciseEnd` extras, the kit plumbing

**Files:**
- Modify: `frontend/src/components/patterns/exercise/ExerciseEnd.jsx` (optional `children` and `action`)
- Test: `frontend/src/components/patterns/exercise/__tests__/exercise.test.jsx` (two tests added, none changed)
- Modify: `frontend/src/pages/ConjugationDrill.jsx`, `frontend/src/pages/RandomQuiz.jsx`
- Create: `frontend/src/pages/__tests__/ConjugationDrill.test.jsx`, `frontend/src/pages/__tests__/RandomQuiz.test.jsx`
- Modify: `frontend/src/App.jsx` (the two route lines only)
- Modify: `frontend/src/locales/en.json`, `frontend/src/locales/fr.json` (`practice.conjugation.*`, `practice.quiz.*`)
- Create: `frontend/src/kit/fixtures/practice1.js`; Modify: `frontend/src/kit/fixtures/index.js`, `frontend/src/kit/kitState.js`, `frontend/src/kit/__tests__/kit.test.jsx`
- Create (outside the repo): the screenshot script (see Shared tooling)

**Interfaces:**
- Consumes: `ExerciseBar`, `ExerciseCard`, `ExerciseFeedback`, `ExerciseEnd`, `useExerciseKeys`, `focusExerciseCard`, `EXERCISE_PAGE`, `EXERCISE_BODY`, `EXERCISE_ACTION` from `components/patterns/exercise`; `PageState` from `components/patterns`; `Input`, `Select` from `components/ui` (both already glass controls).
- Produces: `ExerciseEnd({ right, total, review, onAgain, backTo, backLabel, children, action })`: `children` (optional node) is drawn inside the end card between the counts and the buttons; `action` (optional node, a link or button styled `EXERCISE_ACTION.secondary`) is drawn in the button row between Again and the way back. Without them the end is exactly as today. `practice1Routes` (kit fixtures) and the `practice1-` frames in `PATTERN_SCREENS`. The screenshot script.

- [ ] **Step 1: Write the failing pattern tests** in `exercise.test.jsx`, `describe("ExerciseEnd")`:

```jsx
it("shows a page's own end content between the counts and the actions", () => {
  at(<ExerciseEnd right={1} total={2} review={1} onAgain={() => {}} backTo="/practice"><p>Per pronoun</p></ExerciseEnd>);
  const extra = screen.getByText("Per pronoun");
  expect(screen.getByRole("region", { name: "Session done" })).toContainElement(extra);
  expect(screen.getByText("1 of 2 right").compareDocumentPosition(extra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(extra.compareDocumentPosition(screen.getByRole("button", { name: "Again" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("takes one more action beside Again and the way back", () => {
  at(<ExerciseEnd right={1} total={1} review={0} onAgain={() => {}} backTo="/practice" action={<a href="/lesson/5">Next lesson</a>} />);
  const row = screen.getByRole("button", { name: "Again" }).parentElement;
  expect(within(row).getByRole("link", { name: "Next lesson" })).toBeInTheDocument();
  expect(within(row).getByRole("link", { name: "Back to Practice" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Write the failing page tests.** `ConjugationDrill.test.jsx` mocks `../../api/progress` (`getConjugationVerbs` resolving `{ data: { verbs: ["parler", "finir"], tenses: ["présent", "imparfait"] } }`, `checkConjugation`) and `../../contexts/AuthContext` (`useAuth` returning a learner of French, `target_language: "fr"`), renders in a `MemoryRouter` with a `Routes`/`useLocation` probe like `Review.test.jsx`, and imports `en`/`fr` locale JSON for names. Tests:
  - `it("is an exercise on the sky in focus")`: `expect(shellRoute("practice/conjugation")).toEqual({ element: "<Surface sky focus><ConjugationDrill /></Surface>", inGroup: false })`.
  - `it("sets up a verb and a tense, then asks the six pronouns in order")`: choose "finir" in `getByLabelText(en.practice.conjugation.verb)` and "imparfait" in the tense select, click `en.practice.conjugation.start`; the card's prompt shows `je`; the bar's count reads `"0 of 6"`.
  - `it("starts at once with ?verb= from the address, as before")`: at `/practice/conjugation?verb=finir` the answer field (`getByRole("textbox")`) shows with no click and has focus.
  - `it("checks an answer with the same call and shows Right, focus on the card")`: start with the default verb and tense, type `parle` and press Enter; `checkConjugation` (resolving `{ is_correct: true, correct_answer: "parle" }`) was called with `("parler", "présent", "je", "parle")`; `findByText(en.exercise.feedback.right)`; `screen.getByRole("region")` has focus.
  - `it("a wrong answer is struck through with the right one beside it")`: `getByText("parlons").closest("del")` and `getByText("parle").closest("ins")` exist.
  - `it("Next and Enter both bring the next pronoun, with focus in its field")`: after feedback, `userEvent.keyboard("{Enter}")` shows `tu` and the textbox has focus; the Next button (`en.practice.conjugation.next`) does the same for `il/elle`.
  - `it("sends one answer however fast Check is pressed twice")`: `checkConjugation` returns a pending promise; submit the form twice; `expect(checkConjugation).toHaveBeenCalledTimes(1)`.
  - `it("ends with the score, each pronoun's answer and Again for the same verb and tense")`: answer all six (one wrong); `findByRole("heading", { name: en.exercise.end.title })`; `getByText("5 of 6 right")`; a list named `en.practice.conjugation.results` has six items; Again shows `je` again, the region has focus, `getConjugationVerbs` was called once.
  - `it("a failed check says so in the card and keeps the typed answer")`: `checkConjugation` rejects; `findByRole("alert")` has `en.practice.conjugation.checkError`; the textbox still holds the text; no result was recorded (finishing later still counts six).
  - `it("verbs that cannot load show an error with Retry")`: first `getConjugationVerbs` rejects; `findByRole("alert")`; Retry loads the setup.
  - `it("a learner of English sees it is coming, with the assistant and the way back")`: `getByText(en.common.comingSoonForEnglish)`, link to `/assistant`, link named `en.common.backToPractice`; `getConjugationVerbs` may stay pending (the English state never waits for it).
  - `it("speaks French with tu, with the same keys")`: `keys(fr.practice.conjugation)` equals `keys(en.practice.conjugation)` (a recursive key list, as in `GrammarHub.test.jsx`); in French the Start button reads `fr.practice.conjugation.start`.

  `RandomQuiz.test.jsx` mocks `../../api/client` (`get`):
  - `it("is an exercise on the sky in focus")`: `shellRoute("practice/quiz/random")` is `{ element: "<Surface sky focus><RandomQuiz /></Surface>", inGroup: false }`.
  - `it("says it is finding a quiz, then goes to it, replacing the address")`: `getByRole("status")` shows `en.practice.quiz.finding`; `get` resolves `{ data: { lesson_id: 4 } }`; the probe shows `/practice/quiz/4`.
  - `it("with no quiz yet, says so with the way back to Practice")`: `get` rejects; `findByText(en.practice.quiz.noneYet)`; link `en.common.backToPractice` to `/practice`; Leave (`en.exercise.leave`) to `/practice`.

- [ ] **Step 3: Write the failing kit test change.** In `kit.test.jsx`, "the board has a frame for each of the five pilots": compare `PATTERN_SCREENS.slice(0, 5).map((s) => s.route)` with the five pilot routes (unchanged list); keep the loop over every `PATTERN_SCREENS` entry (two frames, 390 and 1280). Add `expect(PATTERN_SCREENS.map((s) => s.route)).toContain("/practice/conjugation?verb=parler")`. The existing `it.each(PATTERN_SCREENS ...)("the %s frame renders its page")` then covers the new frame. Selector change to list: the "five pilots" assertion now reads the first five entries.

- [ ] **Step 4: Run them to see them fail**

Run: `npx vitest run src/components/patterns/exercise src/pages/__tests__/ConjugationDrill.test.jsx src/pages/__tests__/RandomQuiz.test.jsx src/kit/__tests__/kit.test.jsx src/pages/__tests__/BackLinks.test.jsx`
Expected: the new tests FAIL (no `children`/`action`, old markup, routes still in the column group, no frame); `BackLinks.test.jsx` passes.

- [ ] **Step 5: Implement `ExerciseEnd` `children` and `action`** in `ExerciseEnd.jsx` as described under Interfaces; update its comment.

- [ ] **Step 6: Move `ConjugationDrill` onto the pattern.** Keep every state, call and the `?verb=` auto start. Layout: `EXERCISE_PAGE` > `ExerciseBar` (title `practice.conjugation.title`, `done` = results so far, `total` = 6 while drilling else 0, `backTo` `/practice`) > `EXERCISE_BODY` > one card per state:
  - English learner (checked first, before loading, as today): a card with `PageState kind="empty" on="panel"` (message `common.comingSoonForEnglish`, the line `common.askAssistantInstead`, and an action row: a `Link` to `/assistant` (`EXERCISE_ACTION.primary`, `practice.conjugation.openAssistant`) and a `Link` to `/practice` (`EXERCISE_ACTION.secondary`, `common.backToPractice`)).
  - Loading: `PageState kind="loading"`. Verbs failed: card with `PageState kind="error" on="panel"` and `onRetry` (re-request the verbs: add an `attempt` state to the effect; add a `.catch`).
  - Setup: card titled `practice.conjugation.setupTitle`, two labelled `Select`s (`practice.conjugation.verb`, `practice.conjugation.tense`), Start (`EXERCISE_ACTION.primary`).
  - Drill: card labelled by the prompt (the subject and a blank, the verb and tense as a quiet line); a form with `Input` (`autoFocus`, `aria-label` `practice.conjugation.answerLabel`, `lang="fr"`) and Check; after the answer, `ExerciseFeedback` keyed by the subject index (`correct`, `given`, `expected` = `correct_answer`, `why` = `explanation`, `lang="fr"`) and Next (`practice.conjugation.next`, or `practice.conjugation.seeResults` on the sixth).
  - End: `ExerciseEnd` (`right`, `total` 6, `review` = wrong count, `onAgain` = the existing `startDrill`, `backTo` `/practice`) with `children`: a list (`aria-label` `practice.conjugation.results`, inside a `text-left` inner `div`) of the six pronouns, a right answer in `text-ok`, a wrong one as the pattern's struck pair (reuse `ExerciseFeedback`'s look via `StruckAnswer` from `components/patterns/StruckAnswer`).
  - Keys: while feedback shows, `useExerciseKeys` binds Enter and Space to Next (`preventDefault`).
  - Focus: a `steppedRef` as in `SRSReview.jsx`; after an answer, the end, a Retry or Again, `focusExerciseCard()`; a new pronoun's field takes focus itself.
  - One answer at a time: a `submittingRef` guard in `handleSubmit`, released when the call settles. A failed check shows an error line (`role="alert"`, `text-err`, the server's `detail` or `practice.conjugation.checkError`) above the field, keeps the text and records nothing.
  - Drop `PageHeader`, `EmptyState`, `staggerDelay`, gradients and `animate-*` classes.

- [ ] **Step 7: Move `RandomQuiz` onto the pattern.** `ExerciseBar` (title `practice.quiz.title`, `backTo` `/practice`); while finding: `PageState kind="loading"` with `practice.quiz.finding`; on failure: a card with `PageState kind="empty" on="panel"`, message `practice.quiz.noneYet`, action a `Link` to `/practice` (`EXERCISE_ACTION.secondary`, `common.backToPractice`). Same request, same `replace` navigation.

- [ ] **Step 8: Routes and copy.** In `App.jsx` remove the `practice/quiz/random` and `practice/conjugation` lines from the column group and add, after `practice/srs`, `<Route path="practice/quiz/random" element={<Surface sky focus><RandomQuiz /></Surface>} />` and `<Route path="practice/conjugation" element={<Surface sky focus><ConjugationDrill /></Surface>} />`. Add the keys named above to both locale files (English as the old page said it, French with "tu"), plus `practice.quiz.title` ("Quiz").

- [ ] **Step 9: Kit plumbing and the frame.** Create `practice1.js` with `practice1Routes`: `get /progress/conjugation/verbs/` (a few real verbs and tenses) and `post /progress/conjugation/check/` (`{ is_correct: true, correct_answer: <the body's answer> }`). Spread it into `ROUTES`. Append `{ id: "practice1-conjugation", route: "/practice/conjugation?verb=parler", learner: "fr" }` to `PATTERN_SCREENS`. Write the screenshot script.

- [ ] **Step 10: Run the task's tests and the gate**

Run: `npx vitest run src/components/patterns/exercise src/pages/__tests__/ConjugationDrill.test.jsx src/pages/__tests__/RandomQuiz.test.jsx src/pages/__tests__/BackLinks.test.jsx src/kit src/__tests__ src/components/shell`, then `npm test`, `npm run lint`, `npm run kit:build`.
Expected: all PASS, lint clean, kit builds.

- [ ] **Step 11: Screenshots.** Take shots for `practice1-conjugation=/practice/conjugation?verb=parler` (Shared tooling) and check them.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/components/patterns/exercise frontend/src/pages/ConjugationDrill.jsx frontend/src/pages/RandomQuiz.jsx frontend/src/pages/__tests__/ConjugationDrill.test.jsx frontend/src/pages/__tests__/RandomQuiz.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json frontend/src/kit
git commit -m "feat(practice): conjugation and random quiz on the Exercise pattern, on the sky"
```

---

### Task 2: Dictation and Pronunciation on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/Dictation.jsx`, `frontend/src/pages/Pronunciation.jsx`
- Create: `frontend/src/pages/__tests__/Dictation.test.jsx`, `frontend/src/pages/__tests__/Pronunciation.test.jsx`
- Modify: `frontend/src/App.jsx` (two route lines), `frontend/src/locales/en.json`, `frontend/src/locales/fr.json` (`practice.dictation.*`, `practice.pronunciation.*`)

**Interfaces:**
- Consumes: the Exercise pieces and `PageState` as in Task 1; `AudioPlayButton` (`components/AudioPlayButton.jsx`: `text`, `label`, `showLabel`), which calls the same `generateTTS`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing tests.** Both files mock `../../contexts/AuthContext` (a learner of French) and stub `window.Audio` with a class whose instances record `src` and have `play: vi.fn(() => Promise.resolve())` and `pause: vi.fn()`.

  `Dictation.test.jsx` mocks `../../api/media` (`startDictation` resolving `{ data: { audio_clip: { id: 3, audio_url: "/media/clip-3.mp3" } } }`, `checkDictation`):
  - `it("is an exercise on the sky in focus")`: `shellRoute("practice/dictation")` is `{ element: "<Surface sky focus><Dictation /></Surface>", inGroup: false }`.
  - `it("starts on request, plays the clip once and offers Replay")`: click `en.practice.dictation.start`; one `Audio` with `src` `/media/clip-3.mp3` played; the field has focus; Replay (`en.practice.dictation.replay`) plays a second one.
  - `it("checks the typed sentence, trimmed, and shows the result in the card")`: type `  Le chat dort.  `, press Enter; `checkDictation` called with `(3, "Le chat dort.")`; with `{ correct: false, expected: "Le chat dort.", user_text: "Le chat dor.", accuracy: 0.82, xp_earned: 5 }`: `getByText("Le chat dor.").closest("del")`, `getByText("82%")`, the session XP line `en.practice.dictation.xpSession` with 5; the region has focus.
  - `it("Next sentence starts a new clip")`: `startDictation` called twice; the field is empty and focused.
  - `it("a start that fails shows the error with Retry, which starts again")` and `it("a check that fails keeps the typed sentence and says so")` (`role="alert"`, the field keeps its value).
  - `it("sends one sentence however fast Check is pressed twice")`: `checkDictation` pending; submit twice; called once.
  - `it("stops the clip when leaving")`: start, then `unmount()`; the last `Audio`'s `pause` was called.
  - `it("a learner of English sees it is coming, with the assistant and the way back")` and `it("speaks French with tu, with the same keys")` (`practice.dictation`).

  `Pronunciation.test.jsx` mocks `../../api/client` (`get` resolving `{ data: { id: 7, french: "bonjour", english: "hello", pronunciation: "bɔ̃.ʒuʁ" } }`), `../../api/media` (`checkPronunciation`, `generateTTS` resolving `{ data: { audio_url: "/media/tts.mp3" } }`); stubs `navigator.mediaDevices.getUserMedia` resolving a stream `{ getTracks: () => [track] }` with `track.stop = vi.fn()`, and `window.MediaRecorder` as a class with `isTypeSupported` (static, true), `start()` setting `state = "recording"`, `stop()` setting `state = "inactive"` and calling `ondataavailable({ data: new Blob(["x"]) })` then `onstop()`:
  - `it("is an exercise on the sky in focus")` (`practice/pronunciation`, `<Pronunciation />`).
  - `it("shows the word, how it sounds and its meaning, and Listen plays it")`: region named "bonjour"; `/bɔ̃.ʒuʁ/`; "hello"; the button `en.practice.pronunciation.listen` calls `generateTTS("bonjour")`.
  - `it("records on request and sends the recording with the word")`: click `en.practice.pronunciation.record`; `getUserMedia({ audio: true })`; the button now reads `en.practice.pronunciation.stop`; click it; `checkPronunciation` called with `(expect.any(Blob), "bonjour", 7)`; with `{ accuracy_score: 0.85, transcription: "bonjour", expected_text: "bonjour", feedback: "Nice." }` the card shows `85%`, the heard text and the feedback; the region has focus; `track.stop` was called.
  - `it("Try again clears the result; Next word loads another word")`: focus on the region after each.
  - `it("a refused microphone says how to allow it")`: `getUserMedia` rejects `Object.assign(new Error("no"), { name: "NotAllowedError" })`; `findByText(en.practice.pronunciation.denied)`.
  - `it("leaving while recording turns the microphone off")`: start recording, `unmount()`; `track.stop` called and `checkPronunciation` not called.
  - `it("a word that cannot load shows an error with Retry")`, `it("a learner of English sees it is coming, with the assistant and the way back")`, `it("speaks French with tu, with the same keys")` (`practice.pronunciation`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/pages/__tests__/Dictation.test.jsx src/pages/__tests__/Pronunciation.test.jsx`
Expected: FAIL (old markup, routes in the column group, no cleanup).

- [ ] **Step 3: Move `Dictation` onto the pattern.** Bar: title `practice.dictation.title`, no total (the exercise has no fixed length), `backTo` `/practice`. One card per phase: idle (title `practice.dictation.readyTitle`, the line, Start `EXERCISE_ACTION.primary`, `DictationIcon` drawn `mono`), listening (Replay as `EXERCISE_ACTION.secondary` with `PlayIcon`; a form with `Input` `autoFocus`, `lang="fr"`, label `practice.dictation.typeLabel`; Check), answered (`ExerciseFeedback` keyed by the clip id with `correct`, `given` = `user_text`, `expected` = `expected ?? expected_text`, `lang="fr"`; the accuracy as a quiet line `practice.dictation.accuracy`; Next sentence). The session XP (`useCountUp`) is a quiet line in the card. A failed start: `PageState kind="error" on="panel"` with `onRetry` = start; a failed check: an error line in the card, the text kept, Check again. Keep `resolveAudioUrl`, the play-on-start and replay calls; keep the current `Audio` in a ref and pause it on unmount (an effect cleanup). A `submittingRef` guard around the check. Focus as in the Global Constraints. English learners: the Task 1 "coming" card.

- [ ] **Step 4: Move `Pronunciation` onto the pattern.** Bar: title `practice.pronunciation.title`, `backTo` `/practice`. The card is labelled by the word (`lang="fr"`, large), then `/pronunciation/`, the meaning; `AudioPlayButton text={word.french} label={t("practice.pronunciation.listen")} showLabel` replaces the hand-made Listen button (same `generateTTS` call); the record button (`EXERCISE_ACTION.primary`, `PronunciationIcon` drawn `mono`) toggles start and stop with its label; while analysing, `practice.pronunciation.analysing` as a status. The result: the accuracy in `text-ok` / `text-warn` / `text-err` by the same thresholds (0.8, 0.5) with the label `practice.pronunciation.accuracy` beside it (the number is text, the colour only adds to it), "We heard" and "Expected" lines, the feedback, then Try again (`EXERCISE_ACTION.secondary`) and Next word (`EXERCISE_ACTION.primary`). The denied note is a line in the card. Keep the stream and the recorder in refs; on unmount, stop a recording recorder without sending (clear `onstop` first) and stop every track. Loading: `PageState kind="loading"`; a word that fails: `PageState kind="error" on="panel"` with `onRetry` = `loadWord`. English learners: the "coming" card.

- [ ] **Step 5: Routes and copy.** Move `practice/dictation` and `practice/pronunciation` out of the column group to `<Surface sky focus>` lines beside Task 1's. Add every string the two pages show to their namespaces (keep the existing `title` and `subtitle` keys).

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run src/pages/__tests__/Dictation.test.jsx src/pages/__tests__/Pronunciation.test.jsx src/pages/__tests__/BackLinks.test.jsx src/__tests__`, then `npm test`, `npm run lint`.
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/pages/Dictation.jsx frontend/src/pages/Pronunciation.jsx frontend/src/pages/__tests__/Dictation.test.jsx frontend/src/pages/__tests__/Pronunciation.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json
git commit -m "feat(practice): dictation and pronunciation on the Exercise pattern; sound and microphone stop on leaving"
```

---

### Task 3: Quiz on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/Quiz.jsx`
- Modify: `frontend/src/components/quiz/MatchPairsQuestion.jsx`, `OddOneOutQuestion.jsx`, `ReorderQuestion.jsx`, `ErrorDetectQuestion.jsx`, `ListenChooseQuestion.jsx` (look and copy only; props, logic and timers unchanged; only `Quiz.jsx` imports them)
- Create: `frontend/src/pages/__tests__/Quiz.test.jsx`
- Modify: `frontend/src/App.jsx` (one route line), locales (`practice.quiz.*`), `frontend/src/kit/fixtures/practice1.js`, `frontend/src/kit/kitState.js`

**Interfaces:**
- Consumes: `ExerciseEnd` `children` and `action` (Task 1); `AnswerButtons` (`options` of `{ key, label, tone, onChoose }`, `label`, `disabled`); `Expandable` (by items) from `components/patterns`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing tests.** `Quiz.test.jsx` mocks `../../api/practice` (`startQuiz`, `submitAnswer`, `completeQuiz`), `../../api/progress` (`completeLesson`), `../../api/media` (`generateTTS`), `../../contexts/ToastContext` (`useToast` returning `{ showToast }`), `../../contexts/AuthContext`, `../../hooks/useResumeSession` (`markActivity`, `clearActivity`) and `../../utils/quizEnhancer` (`enhanceQuestions: vi.fn((qs) => qs)`, so question types are fixed by the test). Route `/practice/quiz/:lessonId` at `/practice/quiz/3` with a location probe. Questions: `q1` mcq with four options, `q2` `translate` text question.
  - `it("is an exercise on the sky in focus")`: `shellRoute("practice/quiz/:lessonId")` is `{ element: "<Surface sky focus><Quiz /></Surface>", inGroup: false }`.
  - `it("asks a choice question with the answer buttons; key 2 chooses the second")`: group named `en.practice.quiz.choices`; `keyboard("2")`; `submitAnswer("s1", "q1", <option 2>)`; `markActivity` called with the quiz route.
  - `it("shows Right or Not quite with the right answer and the why; focus on the card")`: `findByText(en.exercise.feedback.wrong)`, struck given, `ins` expected, the explanation; the region has focus; the buttons are disabled.
  - `it("Enter continues once after the answer")`: `keyboard("{Enter}")` shows q2's prompt and the bar reads `"1 of 2"`; a second Enter before answering does not call `completeQuiz`.
  - `it("a text question takes focus in its field; Enter there checks and does not continue")`: on q2 the textbox has focus; type and Enter: `submitAnswer` called once and q2's feedback shows (no completion yet).
  - `it("an enhanced question is scored in the browser, with no request")`: `enhanceQuestions` returns an `odd_one_out` question; choosing the odd word shows Right; `submitAnswer` not called.
  - `it("ends with the score, the answers on demand, Next lesson and Again")`: `completeQuiz` resolves `{ score: 1, total_questions: 2, lesson_title: "Au marché", xp_earned: 10 }`, `completeLesson` `{ next_lesson: { id: 5 }, xp_earned: 20 }`; heading `en.exercise.end.title`; `"1 of 2 right"`; link `en.practice.quiz.nextLesson` to `/lesson/5`; a toggle named by `en.practice.quiz.showAnswers` with `aria-expanded="false"` opens a list of two answers; `showToast` called twice; `clearActivity` called.
  - `it("Again starts a new quiz in place: same address, focus on the new card")`: `startQuiz` called twice; probe still `/practice/quiz/3`; the region has focus.
  - `it("Leave and the way back go to the lesson")`: Leave link `href` `/lesson/3`; the end's back link `en.practice.quiz.backToLesson` to `/lesson/3`.
  - `it("a quiz that cannot start shows the error with Retry")`, `it("a quiz that cannot be completed shows the error with Retry, which completes again")`, `it("a failed lesson completion still shows the result")` (`completeLesson` rejects).
  - `it("a learner of English gets the questions as sent")`: `enhanceQuestions` not called.
  - `it("speaks French with tu, with the same keys")` (`practice.quiz`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/pages/__tests__/Quiz.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Move `Quiz` onto the pattern.** `Quiz` holds a `round` and renders `QuizRound key={round} onAgain={...} again={round > 0}` (as `SRSReview` does); the round keeps today's state, calls, `FEEDBACK_DELAY` (350 ms), enhancement rule, toasts, `markActivity`/`clearActivity` and `completeLesson`. Bar: title `practice.quiz.title`, `done` = answered, `total` = questions, `backTo` `/lesson/${lessonId}`. The card is labelled by the prompt. A `mcq` is `AnswerButtons` under the card (options as given, tone `neutral`, `disabled` once answered); a text question is a form in the card (`Input` `autoFocus`, label `practice.quiz.translateLabel` or `practice.quiz.fillLabel`, Check). The enhanced types render their components inside the card. After an answer: `ExerciseFeedback` keyed by the question id (`given` = the learner's string; for a boolean answer that is wrong (reorder) `given` = `t("practice.quiz.wrongOrder")`; `expected` = the right answer; `why` = the explanation), then Continue (`EXERCISE_ACTION.primary`). Keys: Enter and Space continue while feedback shows (`useExerciseKeys`, replacing the window listener). The end: `ExerciseEnd` (`right` = score, `total`, `review` = total minus score, `onAgain`, `backTo` `/lesson/${lessonId}`, `backLabel` `practice.quiz.backToLesson`, `action` = the Next lesson link when there is one, `children` = the lesson's title as a quiet line and an `Expandable` by items with `limit={0}`, `moreLabel` `practice.quiz.showAnswers`, rendering each answer as right in `text-ok` or the struck pair, inside a `text-left` inner `div`). No `TriumphHero`, no confetti, no `reloadDocument`. Start or completion failures: a card with `PageState kind="error" on="panel"` and `onRetry` (start: remount the round; completion: call the completion again). Focus as in the Global Constraints.

- [ ] **Step 4: Restyle the five question components.** Replace `surface-*`, `primary-*`, gradient and `animate-*` classes with glass tokens: options and tiles are `glass-control` buttons with `text-fg`, a chosen one `bg-(--sheet-fill)` with bold text, matched ones `text-ok` with `CheckIcon`, a wrong flash `text-err` (never colour alone: keep or add the icon), focus `GLASS_FOCUS`, sizes at least 44 px; their English labels and lines through `t()` under `practice.quiz.*` (French with "tu"). Props, state and timers stay as they are.

- [ ] **Step 5: Route, copy, frame.** Move `practice/quiz/:lessonId` to `<Surface sky focus><Quiz /></Surface>` beside the other exercises. Add the keys. Fixtures: `post /practice/quiz/start/` (session `1`, a French mcq with four options and a translate question; made-up words), `post /practice/quiz/1/answer/`, `post /practice/quiz/1/complete/`. Frame `{ id: "practice1-quiz", route: "/practice/quiz/1", learner: "fr" }`.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run src/pages/__tests__/Quiz.test.jsx src/kit src/__tests__`, then `npm test`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 7: Screenshots.** Shots for `practice1-quiz=/practice/quiz/1`; check long options wrap at 320 px.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/Quiz.jsx frontend/src/components/quiz frontend/src/pages/__tests__/Quiz.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json frontend/src/kit
git commit -m "feat(practice): the lesson quiz on the Exercise pattern, with a calm end and Again in place"
```

---

### Task 4: Grammar topic on the Reading pattern, Grammar drill on the Exercise pattern

**Files:**
- Modify: `frontend/src/pages/GrammarTopic.jsx`, `frontend/src/pages/GrammarDrill.jsx`
- Test: `frontend/src/pages/__tests__/GrammarTopic.test.jsx` (tests added; no existing selector is expected to change)
- Create: `frontend/src/pages/__tests__/GrammarDrill.test.jsx`
- Modify: `frontend/src/App.jsx` (two route lines), locales (`grammar.topic.*`, `grammar.drill.*`), `frontend/src/kit/fixtures/practice1.js`, `frontend/src/kit/kitState.js`

**Interfaces:**
- Consumes: `ReadingSheet` (`back`, `meta`, `title`, `titleRef`), `ReadingMeta` (`chips`), `READING_FOCUS` from `components/patterns/reading`; `ExerciseEnd` `children` (Task 1); `AnswerButtons`; `ProgressBar` from `components/ui/ProgressBar`.
- Produces: nothing other tasks use. The drill keeps its contract with the topic page: `sessionStorage["grammar_session_<id>"]` holds the start response, the route is `/grammar/drill/<id>`.

- [ ] **Step 1: Write the failing tests.**

  `GrammarTopic.test.jsx`, added:
  - `it("is a reading page on the sky")`: `shellRoute("grammar/topics/:slug")` is `{ element: "<Surface sky><GrammarTopic /></Surface>", inGroup: false }`.
  - `it("sits on one reading sheet, the back link first")`: `document.querySelector("[data-reading-sheet]")` contains the h1 and the link `All grammar topics`.
  - `it("loading is one quiet status line, with the back link")`: `getGrammarTopic` pending; `getByRole("status")` has `en.grammar.topic.loading`; the back link is there.
  - `it("after a Retry that works, focus is on the title")`: first call rejects; Retry; the h1 has focus.

  `GrammarDrill.test.jsx` mocks `../../api/grammar` (`submitGrammarAnswer` resolving, `completeGrammarSession`, `startGrammarSession`), `../../contexts/ToastContext`, `../../hooks/useResumeSession`; seeds `sessionStorage` with `grammar_session_9` = `{ session_id: 9, topic: { id: 3, slug: "passe-compose", title: "Le passé composé", cefr_level: "A2" }, items: [mcq i1 (options "ai", "suis", "es", "a"; correct "ai"; explanation), fill_blank i2 (correct "ne, pas")] }`; route `/grammar/drill/:sessionId` with a probe.
  - `it("is an exercise on the sky in focus")`: `shellRoute("grammar/drill/:sessionId")` is `{ element: "<Surface sky focus><GrammarDrill /></Surface>", inGroup: false }`.
  - `it("asks each item with the bar's count; key 1 answers the choice")`: bar title `Le passé composé`, `"0 of 2"`; `keyboard("1")`; `submitGrammarAnswer("9", "i1", "ai", true)` (the session id is the route's string, as today); Right shows; the region has focus.
  - `it("accepts other case and spacing, and a comma answer in either order")`: on i2, typing `  PAS   ne ` is right.
  - `it("Enter continues once after the feedback; Enter in the field checks")`.
  - `it("ends with the score, the mastery and the XP")`: `completeGrammarSession` resolves `{ score: 2, total: 2, accuracy: 100, mastery_after: 72, mastery_delta: 6, new_status: "learning", xp_earned: 15 }`; `"2 of 2 right"`; a progress bar named `en.grammar.drill.mastery` at 72; the line `en.grammar.drill.climbed` with 6; `showToast` called; `clearActivity` called.
  - `it("Again starts a new drill of the same topic")`: `startGrammarSession` resolves `{ data: { session_id: 10, topic: ..., items: [...] } }`; called with `{ topicId: 3, mode: "drill" }`; `sessionStorage["grammar_session_10"]` set; probe shows `/grammar/drill/10`; the new round's card has focus.
  - `it("Leave and the way back go to the topic page")`: both to `/grammar/topics/passe-compose`.
  - `it("with no stored session, says so and leads back to Grammar")`: empty `sessionStorage`; `findByText(en.grammar.drill.expired)`; a link to `/grammar`; no request.
  - `it("saving the end fails: an error with Retry that saves again")`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/pages/__tests__/GrammarTopic.test.jsx src/pages/__tests__/GrammarDrill.test.jsx`
Expected: the new tests FAIL; the existing GrammarTopic tests pass.

- [ ] **Step 3: Move `GrammarTopic` onto the Reading pattern.** `ReadingSheet` with `back={{ to: "/grammar/library", label: t("grammar.library.title") }}` in every state; meta `ReadingMeta chips={[topic.cefr_level, topic.category_name, masteryNote(topic, t)]}`; `title` and `titleRef`. Loading: `PageState kind="loading" on="panel"` (`grammar.topic.loading`); error: `PageState kind="error" on="panel"` with `onRetry` and `messageRef`. The sections keep their ids, headings (`SheetHeading`), `ReadingMarkdown`, `Formula`, `Example`, exceptions list and the mistakes markup (its classes and screen-reader line are tested). Start a drill stays a `Button` with the same call and route; its error line stays `role="alert"`. No `Sheet`, `SheetTitle`, `MarginNote` or `Skeleton`.

- [ ] **Step 4: Move `GrammarDrill` onto the Exercise pattern.** `GrammarDrill` reads `sessionId` and renders `DrillRound key={sessionId}` so a new session starts clean. Keep `normalize`, `isAnswerCorrect`, `FEEDBACK_DELAY`, `submitGrammarAnswer` (fire and forget, as today), `markActivity`/`clearActivity`, the XP toast. Bar: title `data.topic.title`, `done` = idx answered, `total`, `backTo` `/grammar/topics/${slug}` (or `/grammar` when there is no session). The card: the level as a quiet line, the prompt as its label; mcq as `AnswerButtons` under the card; text types as a form with `Input` (`autoFocus`, `autoComplete="off"`, `spellCheck={false}`, label from `grammar.drill.label.<type>`). After an answer: `ExerciseFeedback` keyed by item id (`given`, `expected` = `correct_answer`, `why` = `explanation`), Next / See results; Enter and Space continue (`useExerciseKeys`). No session: a card with `PageState kind="empty" on="panel"` (`grammar.drill.expired`, action a `Link` to `/grammar`, `grammar.drill.backToGrammar`). End: `ExerciseEnd` (`right` = score, `total`, `review`, `onAgain` = start a new session with the same call the topic page makes, store it, `navigate` to `/grammar/drill/<id>`; `backTo` the topic, `backLabel` `grammar.drill.backToTopic`) with `children`: `ProgressBar` (`value` = mastery_after / 100, `label` `grammar.drill.mastery`) and one line (`grammar.drill.mastered`, `grammar.drill.climbed` with the delta, or `grammar.drill.repeat`). A failed completion or a failed Again: `PageState kind="error" on="panel"` with `onRetry`. No `TriumphHero`, no emoji-like headline.

- [ ] **Step 5: Routes, copy, frame.** `grammar/topics/:slug` becomes `<Surface sky><GrammarTopic /></Surface>`; `grammar/drill/:sessionId` leaves the column group as `<Surface sky focus><GrammarDrill /></Surface>`. Add the keys. Fixture: `get /^\/grammar\/topics\/[^/]+\/$/` answering a made-up topic `passe-compose-avoir` with a markdown explanation that has a table, a formula, three examples, two exceptions and two common mistakes. Frame `{ id: "practice1-grammar-topic", route: "/grammar/topics/passe-compose-avoir", learner: "fr" }`.

- [ ] **Step 6: Run the task's tests and the gate**

Run: `npx vitest run src/pages/__tests__/GrammarTopic.test.jsx src/pages/__tests__/GrammarDrill.test.jsx src/pages/__tests__/GrammarHub.test.jsx src/kit src/__tests__`, then `npm test`, `npm run lint`, `npm run kit:build`.
Expected: all PASS (`GrammarHub.test.jsx` checks the whole `grammar` namespace has the same keys in both languages).

- [ ] **Step 7: Screenshots.** Shots for `practice1-grammar-topic=/grammar/topics/passe-compose-avoir`; check the table and the formula fit the sheet at 320 px (they may scroll inside their own box, not the page).

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/GrammarTopic.jsx frontend/src/pages/GrammarDrill.jsx frontend/src/pages/__tests__/GrammarTopic.test.jsx frontend/src/pages/__tests__/GrammarDrill.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json frontend/src/kit
git commit -m "feat(grammar): a topic on the Reading pattern and its drill on the Exercise pattern"
```

---

### Task 5: Grammar library on the Library pattern, `LibraryHeader` more filters

**Files:**
- Modify: `frontend/src/components/patterns/library/LibraryHeader.jsx` (optional `moreFilters`)
- Test: `frontend/src/components/patterns/library/__tests__/library.test.jsx` (tests added)
- Modify: `frontend/src/pages/GrammarLibrary.jsx`
- Test: `frontend/src/pages/__tests__/GrammarLibrary.test.jsx` (selectors below change)
- Modify: `frontend/src/App.jsx` (one route line), locales (`grammar.library.*`), `frontend/src/kit/kitState.js`

**Interfaces:**
- Consumes: `LibraryHeader`, `TileGrid`, `Tile`, `LIBRARY_PAGE`, `LIBRARY_SKY_LINK` from `components/patterns/library`.
- Produces: `LibraryHeader({ eyebrow, title, line, filters, titleRef, moreFilters })`: `moreFilters` (optional) is an array of objects of the same shape as `filters`; each is drawn as its own chip row (the same `FilterRow`: one labelled group, sideways scroll, fades) under the first, in order. Without it the header is exactly as today.

- [ ] **Step 1: Write the failing pattern tests** in `library.test.jsx`, `describe("LibraryHeader")`:
  - `it("draws more filter rows under the first, each its own labelled group")`: `filters` (label "Category") and `moreFilters` of two (labels "Level", "Mastery"); three groups by those names, in that order in the document; clicking "B1" in "Level" calls only that row's `onChange` with "B1".
  - `it("without more filters, draws one row as before")`: one `group`.

- [ ] **Step 2: Change the page tests** in `GrammarLibrary.test.jsx`. Selector changes to list in the PR:
  - "lists the topics...": drop `rows[0].querySelector("svg text")` "Vu" (the tile's name already says "Mastered"); replace `rows[1].querySelector("svg")` null with `within(rows[1]).getByRole("progressbar")` (every tile has its bar, 0 included); the rest stays (`href`, "Sujet 1", "A1", "Mastered", "B1", "40%", no "%" on row 3, no "EMOJI").
  - "sends a chosen level and category...": `userEvent.selectOptions(screen.getByLabelText("Category"), "pronouns")` becomes a click on `within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name: "Pronouns" })`; the last check becomes: the "Category" group still has a "Tenses" chip and "Pronouns" is `aria-pressed="true"`.
  - Added: `it("is a library on the sky")`: `shellRoute("grammar/library")` is `{ element: "<Surface sky><GrammarLibrary /></Surface>", inGroup: false }`.
  - Added: `it("keeps the category and level in the address")`: after choosing B1 and Pronouns, the probe reads `?category=pronouns&level=B1` (order as `URLSearchParams` writes it); "All" removes the parameter.
  - Added: `it("after a Retry that works, focus is on the title")`.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/components/patterns/library src/pages/__tests__/GrammarLibrary.test.jsx`
Expected: FAIL.

- [ ] **Step 4: Implement `moreFilters`** in `LibraryHeader.jsx` (map each entry to a `FilterRow`; give each row its own `key` by label; update the comment).

- [ ] **Step 5: Move `GrammarLibrary` onto the pattern.** `LIBRARY_PAGE` > `LibraryHeader` with `eyebrow` = a `Link` to `/grammar` named `grammar.back` (class `LIBRARY_SKY_LINK`), `title` `grammar.library.title`, `line` `grammar.library.description`, `titleRef`; once topics are loaded: `filters` = categories (label `grammar.library.category`; first chip `grammar.library.allCategories` with value ""; then every `known` category; an unknown `category` from the address shows as its slug, as today), `moreFilters` = levels (`grammar.library.levelsLabel`, "All" + A1 to C2) and mastery (`grammar.library.statusLabel`, "All" + the four statuses). Category and level write the address with `replace: true` as today; mastery stays local. Body: `TileGrid label={t("grammar.library.listLabel")}` of `Tile` (`title`, `status` = level, then `grammar.library.mastered` or `grammar.library.percent` or `grammar.status.not_started`, joined by " · ", `progress` = mastery / 100, `to` the topic); none: `PageState kind="empty"` (`grammar.library.empty`); loading: `PageState kind="loading"` (`grammar.library.loading`); error: `PageState kind="error"` with `onRetry` and `messageRef`. No `Sheet`, `Select`, `MarginNote`, `MarkWord`, `Skeleton`.

- [ ] **Step 6: Route and frame.** `grammar/library` becomes `<Surface sky><GrammarLibrary /></Surface>`. The existing `/grammar/topics/` fixture serves it. Frame `{ id: "practice1-grammar-library", route: "/grammar/library", learner: "fr" }`.

- [ ] **Step 7: Run the task's tests and the gate**

Run: `npx vitest run src/components/patterns/library src/pages/__tests__/GrammarLibrary.test.jsx src/pages/__tests__/GrammarHub.test.jsx src/kit src/__tests__`, then `npm test`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 8: Screenshots.** Shots for `practice1-grammar-library=/grammar/library`; check the tiles share one height per grid, the three chip rows scroll sideways on a phone, nothing on the sky uses a muted token.

- [ ] **Step 9: Commit**

```bash
git add frontend/src/components/patterns/library frontend/src/pages/GrammarLibrary.jsx frontend/src/pages/__tests__/GrammarLibrary.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json frontend/src/kit
git commit -m "feat(grammar): the topic library on the Library pattern; LibraryHeader takes more filter rows"
```

---

### Task 6: Today's review on the Exercise pattern, `ExerciseBar` title id

**Files:**
- Modify: `frontend/src/components/patterns/exercise/ExerciseBar.jsx` (optional `titleId`)
- Test: `frontend/src/components/patterns/exercise/__tests__/exercise.test.jsx` (one test added)
- Modify: `frontend/src/pages/Review.jsx`
- Test: `frontend/src/pages/__tests__/Review.test.jsx` (selectors below change)
- Modify: `frontend/src/App.jsx` (one route line), locales (`review.*` if a new string is needed), `frontend/src/kit/fixtures/practice1.js`, `frontend/src/kit/kitState.js`

**Interfaces:**
- Consumes: `ExerciseBar`, `ExerciseCard` (takes `ref`), `focusExerciseCard`, `PageState`; `SessionQuestion`, `FollowUpPanel`, `WrittenLines` unchanged (they already sit on glass on Today).
- Produces: `ExerciseBar({ title, done, total, backTo, titleId })`: `titleId` (optional) is set as the bar's h1 `id`, so a card can be labelled by the exercise's name. Without it the bar is exactly as today.

- [ ] **Step 1: Write the failing pattern test** in `exercise.test.jsx`, `describe("ExerciseBar")`: `it("can give its title an id, so a card can be named by it")`: render the bar with `titleId="t1"` and an `ExerciseCard labelledBy="t1"`; `getByRole("region", { name: <title> })` exists.

- [ ] **Step 2: Change the page tests** in `Review.test.jsx`. Selector changes to list in the PR:
  - "moves focus to the title once the review arrives": the title's focus becomes the card's: `await waitFor(() => expect(screen.getByRole("region", { name: "Review" })).toHaveFocus())` (the meaning holds: the control that opened the review is gone, so focus lands at the top of the new review).
  - "offers Review again...": the same change for the focus after "Review again".
  - "offers Retry when the review cannot be loaded": after Retry, wait for `findByRole("list", { name: "Questions" })` instead of the h1 (the bar's h1 now shows in every state).
  - Added: `it("is an exercise on the sky in focus")`: `shellRoute("today/review")` is `{ element: "<Surface sky focus><Review /></Surface>", inGroup: false }`.
  - Added: `it("its bar counts the answers and Leave goes to Today")`: `"0 of 2"`, after one answer `"1 of 2"`; Leave (`exercise.leave`) has `href` `/today`.
  - Added: `it("loading is one quiet status line")`: `getReview` pending; `getByRole("status")` has `review.loading`.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/components/patterns/exercise src/pages/__tests__/Review.test.jsx`
Expected: FAIL.

- [ ] **Step 4: Implement `titleId`** on the bar's h1; update the comment.

- [ ] **Step 5: Move `Review` onto the pattern.** Keep `Review`'s redirects, `ReviewSheet` keyed by id (rename it `ReviewRound`), every call, the queue, `playOnce`, the follow-ups and `useStartReview`. Layout: `EXERCISE_PAGE` > `ExerciseBar` (`title` `review.title`, `done` = answered, `total`, `backTo` `/today`, `titleId` from `useId`) > `EXERCISE_BODY` > one `ExerciseCard labelledBy={titleId} ref={cardRef}` holding, in an inner `div` with `text-left`: the due note (`review.dueNote`) as a quiet line, `WrittenLines` (same props), the questions list (same `ol`, `aria-label`, stagger and props), the score line (same classes: `motion-pen` is tested) and the Review again row (same `REVIEW_LINK` button and status line). `cardRef` is the `titleRef` given to `useRetryFocus`, and the arrival effect focuses it (`focusExerciseCard()`), as the title was before. Loading: `PageState kind="loading"` with `review.loading`; error: a card with `PageState kind="error" on="panel"`, `onRetry` and `messageRef`, message `review.error`. No `Sheet`, `SheetTitle`, `SheetBlock`, `Skeleton`. Under 560 px of card, check the question options and the Ask panel still fit (they do on Today's panels at 390).

- [ ] **Step 6: Route, frame.** `today/review` becomes `<Surface sky focus><Review /></Surface>`. Fixtures: `get /^\/core\/review\/\d+\/$/` answering a made-up review (id 5, mode due, `due_found` 4, three steps, four items of the Today fixture's kinds, the first answered right, the second answered wrong with an explanation), `post /^\/core\/review\/\d+\/answer\/$/` answering a right result and a summary, `post /^\/core\/review\/\d+\/feedback\/$/` answering `{ not_useful: [] }`. Frame `{ id: "practice1-review", route: "/today/review?id=5", learner: "fr" }`.

- [ ] **Step 7: Run the task's tests and the gate**

Run: `npx vitest run src/components/patterns/exercise src/pages/__tests__/Review.test.jsx src/pages/__tests__/SRSReview.test.jsx src/kit src/__tests__`, then `npm test`, `npm run lint`, `npm run kit:build`.
Expected: all PASS.

- [ ] **Step 8: Screenshots.** Shots for `practice1-review=/today/review?id=5`.

- [ ] **Step 9: Commit**

```bash
git add frontend/src/components/patterns/exercise frontend/src/pages/Review.jsx frontend/src/pages/__tests__/Review.test.jsx frontend/src/App.jsx frontend/src/locales/en.json frontend/src/locales/fr.json frontend/src/kit
git commit -m "feat(today): today's review on the Exercise pattern; ExerciseBar can name the card"
```

---

### Task 7: The docs, the final gate and the pull request text

**Files:**
- Modify: `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`
- Modify (only where they describe these pages' old look): `docs/wiki/Practice-and-Quizzes.md`, `docs/wiki/Grammar-Booster.md`, `docs/wiki/Progress-SRS-and-Conjugation.md`, `docs/wiki/Lingaru-Core.md`

**Interfaces:**
- Consumes: the three pattern extensions (Tasks 1, 5, 6) and the five `practice1-` frames.
- Produces: the text for the pull request (kept in the final report, not in a file).

- [ ] **Step 1: Update `docs/specs/design-system.md`.**
  - "The map the place projects follow": mark **Dictation (done)**, **Pronunciation (done)**, **Conjugation (done)**, **Grammar drill (done)**, **Quiz (done)**, **Random quiz (done)**, **Today's review (done)**, **Grammar topic (done)**, **Grammar library (done)**.
  - "The patterns" table: add `titleId` to `ExerciseBar`, `children` and `action` to `ExerciseEnd`, `moreFilters` to `LibraryHeader`, each with one line on what it does.
  - The kit sentence under the map, and section 3.9: the "Page patterns" group also holds the Practice frames (`/practice/conjugation?verb=parler`, `/practice/quiz/1`, `/grammar/topics/passe-compose-avoir`, `/grammar/library`, `/today/review?id=5`).
  - DS-11 and any line that still lists `/grammar/library`, `/grammar/topics/:slug` or `today/review` as sheet pages: they are pattern pages on the sky now. Find them with `grep -n "grammar/library\|grammar/topics\|today/review\|practice/quiz\|practice/dictation\|practice/pronunciation\|practice/conjugation\|grammar/drill" docs/specs/design-system.md`.
  - "Rules every pattern page follows", Focus: add that an exercise whose next step shows a text field lets the field take focus, and that Today's review focuses its card when it arrives because the control that opened it is gone.

- [ ] **Step 2: Update `docs/wiki/Frontend-Design-System.md`** the same way: the Page patterns paragraph (the kit's Practice frames, the three optional props), the "To move a page onto a pattern" steps if a rule above is new, and the Cahier section's list of sheet routes (lines naming `grammar/library`, `grammar/topics/:slug`). Then grep the four wiki pages listed under Files for descriptions of these pages' old look (`PageHeader`, "TriumphHero", "confetti", "sheet", "gradient") and correct only those sentences.

- [ ] **Step 3: Check the docs for forbidden characters**

Run (repo root): `grep -rnP "\x{2014}|\x{2013}" docs/specs/design-system.md docs/wiki frontend/src`
Expected: no output.

- [ ] **Step 4: The full gate**

Run in `frontend/`: `npm test`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`.
Expected: every command exits 0. If one fails, fix it in the task that owns the code, with its own commit.

- [ ] **Step 5: The final screenshots.** One run for all five frames: `practice1-conjugation=/practice/conjugation?verb=parler`, `practice1-quiz=/practice/quiz/1`, `practice1-grammar-topic=/grammar/topics/passe-compose-avoir`, `practice1-grammar-library=/grammar/library`, `practice1-review=/today/review?id=5`. Check each as in Shared tooling.

- [ ] **Step 6: Commit**

```bash
git add docs/specs/design-system.md docs/wiki
git commit -m "docs(design-system): Practice 1 pages are on their patterns; the new optional props and kit frames"
```

- [ ] **Step 7: Write the pull request text** (in the final report; do not push or open it): the nine pages and their surfaces; the three optional pattern props (`ExerciseBar` `titleId`, `ExerciseEnd` `children` and `action`, `LibraryHeader` `moreFilters`), each leaving existing uses unchanged (spec section 3); every changed test selector (Task 1 Step 3, Task 5 Step 2, Task 6 Step 2); the behaviour changes that are fixes (sound and microphone stop on leaving, one answer per press, errors with Retry where a page used to stick); "Again" in Quiz and Grammar drill now starts a new round in place; the screenshot folder `/private/tmp/claude-501/s/949500280503/scratchpad/pl-practice1-shots/`. Before it merges, the branch takes main in with a merge (never a force push), keeping both sides of any conflict in `App.jsx`, the locale files and `PATTERN_SCREENS`.
