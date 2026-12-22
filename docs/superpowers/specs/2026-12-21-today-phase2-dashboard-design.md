# Today page, phase 2: modular Bento widget board and /api/core/home/

Date: 2026-12-21 · Status: approved by owner with revisions (Phase 2 of 3, shipped as PR 2a and PR 2b)

## 1. Intent

Phase 1 (PR #296) made Today's existing rail interactive, surfaced a 1-line personalization cue in the header, clarified practice review vs. flashcards, and put the session first in the DOM on narrow screens.

Phase 2 introduces a **calm, personal, customizable Bento widget board** on `/today`, backed by a single aggregated endpoint `GET /api/core/home/`, while keeping Today's reading and practice session directly reachable underneath.

The guiding principle matches the Sky foundation (`2026-12-13-sky-redesign-foundation-design.md`): frosted glass resting lightly on the learner's own sky, generous breathing room, crisp `Onest` type, honest figures labeled accurately, and controls that adapt to the learner's mode (`general`, `exam`, `agentic`) and preferences without clutter.

## 2. Settled decisions (approved 2026-12-21)

1. **English learners (`target_language == "en"`):** Keep English Today unchanged (greeting + existing Streak, Flashcards due and Word of the day panels). `GET /api/core/home/` returns `404` for learners of English, matching `GET /api/core/today/` and `GET /api/core/report/`.
2. **No duplicate numbers in Today's header:** Drop the header's `"N minutes today"` line (before the session is started) and the header `ReviewLine` (`"6 practice points due for review, Start"`). The Daily Goal widget now carries both daily minutes and practice review, so two figures on one screen can never disagree and the board sits higher on the page. When the session is started, the header line still reports remaining work (`"5 questions left."`, `"Writing left."`, `"You're done for today. Something extra?"`). While `/core/home/` is loading, if it fails, or if it has no `daily_goal`, `ReviewLine` shows in the header as a fallback so core review stays one click away (never both at once). In PR 2b, if a learner hides `daily_goal` in Customize, `ReviewLine` reappears in the header the same way.
3. **Daily goal minutes are explicit estimates:** `goal_minutes` comes from `User.daily_goal_minutes` (default `15`). Because `completed_minutes` is computed from fixed per-activity weights (named in Section 6), the UI labels it as approximate (`"about 8 min"` / `"environ 8 min"`), with the goal on a separate line (`"Goal: 15 min"` / `"Objectif : 15 min"`, or `"Goal reached"` / `"Objectif atteint"`).
4. **Quick Ask privacy (PR 2b):** Never put typed learner text in the URL query string (which leaks into browser history and server access logs). Typed text is passed in React Router navigation state (`navigate("/assistant", { state: { prompt } })`), and `Assistant` reads `location.state?.prompt` first before falling back to `searchParams.get("prompt")`. The fixed suggestion chips pass their prompt in router state too (decision after review), since they carry session labels and article titles; `?prompt=` stays supported for other callers. `Assistant` clears `location.state` once read (replace navigation) so a reload or back/forward does not refill an old prompt.
5. **Preferences preservation (PR 2b):** `PATCH /api/users/me/` replaces the full `preferences` object, so the Customize drawer must send `{ ...user.preferences, today_widgets }`. Server validation checks only `today_widgets` (alongside existing `menu_position`), leaving all other keys untouched. Pinned by a test confirming `menu_position` survives a widget save.
6. **Readiness parity with `/report` (PR 2b):** The exam readiness widget reuses `apps.core.report.build.build_report(user)` directly so its status and section bands can never diverge from `/report`.
7. **Visual polish:**
   - Do not show an internal mode caption (`"General mode"`) above the board.
   - In the 7-day Rhythm widget, use short weekday names (`Mon`, `Tue`, `Wed`, `Thu`, `Fri`, `Sat`, `Sun` via `Intl.DateTimeFormat(lang, { weekday: "short" })`) rather than ambiguous single letters, with full date and XP accessible labels per day.
   - Check the `1366 x 768` laptop screenshot after dropping the duplicate header lines; keep the Bento row compact (~155 to 175 px) so the article begins cleanly in view.
8. **Agentic mode definition (PR 2b):** `/` continues to land `agentic` learners on `/assistant`. When they open `/today`, the Bento board leads with Quick Ask alongside Daily Goal and Word/Trap of the day.
9. **Rollout in two PRs:**
   - **PR 2a (foundation + default board):** Core migration `0017_daily_session_daily_pick`, `GET /api/core/home/` (`date`, `daily_goal`, `rhythm`, `daily_pick`), the three default widgets (`DailyGoalWidget`, `DailyPickWidget`, `RhythmWidget`) in `WidgetBoard`, slim `TodayRail` (`PlanPanel` + `FocusPanel` only), cleaner `Today` header, UI kit fixtures/frames, and headless screenshots at `320`, `1024`, and `1366 x 768`.
   - **PR 2b (customization + exam/agentic widgets):** `today_widgets` preference validation, `CustomizeDrawer` (`ui/Drawer`), `ReadinessWidget` (reusing `build_report`), `QuickAskWidget` (router state for typed prompts), `Assistant.jsx` reading `location.state.prompt`, mode-aware defaults, and additional kit frames (`today-exam`, `today-agentic`).

## 3. Goals, non-goals, anti-goals

**Goals**
- Single aggregated `GET /api/core/home/` endpoint returning widget payloads in one round-trip with bounded queries and zero external API or LLM calls.
- Calm, modular glass widgets backed strictly by real learner data:
  1. `daily_goal` (PR 2a): Minimal SVG progress ring, approximate minutes practised today against `User.daily_goal_minutes`, streak link (`/progress`), practice review trigger (start / continue / weakest points), and flashcards due link (`/practice/srs`).
  2. `word_of_day` (PR 2a): Personalized Word or Trap of the day, frozen at build time in `DailySession.daily_pick` (migration `0017_daily_session_daily_pick`), with audio, build-time reason on its own line, 1-tap Save to flashcards (for words), expandable trap comparison (Escape restores focus), and Ask the assistant.
  3. `rhythm` (PR 2a): Calm 7-day local activity dots with short weekday names, weekly XP, and link to `/progress`.
  4. `readiness` (PR 2b): Reuses `build_report(user)` for TCF / exam learners (countdown, NCLC target, 4 section pills, link to `/report` and `/exam-prep`); for non-TCF learners with practised points, top 2 weakest points linking to grammar guides or weakest-point review.
  5. `quick_ask` (PR 2b): Single-line glass composer handing typed text via router state (`location.state.prompt`), up to 2 fixed session-grounded prompt chips, and up to 3 active agent shortcuts (no emojis).
- Customizable widget drawer (PR 2b) using `ui/Drawer`, preserving all existing `user.preferences` keys (including `menu_position`), with accessible Move up / Move down controls and Reset to mode defaults.
- Full adherence to all Phase 1 review lessons (Section 4).

**Non-goals (deferred to Phase 3 or later)**
- Wiring `MemoryNote` into nightly `DailySession` AI prompts.
- Adding live counts and recommendations to the four hub pages (`Practice`, `Read`, `Ask`, `You`).
- Restyling `OnboardingModal` in the Sky system.
- Pointer-only drag-and-drop reordering.

**Anti-goals**
- Generic SaaS analytics look: no multi-color charts, no emojis, no em-dashes or en-dashes, no ruled or grid backgrounds.
- Presenting estimated minutes as exact tracked time (always labeled `"about N min"` / `"environ N min"`).
- Putting typed learner text into URL query parameters.
- Recomputing any "why this was picked" reason from live progress as the learner answers questions.
- Wrapping middle-dot (`·`) separators between metadata items.

## 4. Lessons from Phase 1 review (baked in from day one)

1. **Saved build-time reasons only:** `DailySession.target_reasons` (migration 0016) already freezes target reasons at build time. Phase 2 reuses `target_reasons` and adds `DailySession.daily_pick` (migration `0017_daily_session_daily_pick`) so the personalized Word / Trap of the day and its reason are chosen once per `(user, session_date)` and never shift as the learner answers questions.
2. **DOM order equals visual order at narrow widths:** Below `lg`, elements appear in the DOM in the exact order they render on screen: Header -> `MobilePlanBar` -> Session -> `TodayRail` (Plan + Focus) -> `WidgetBoard`. CSS Grid placement (`lg:col-span-2 lg:row-start-1` for `WidgetBoard`, `lg:col-start-1 lg:row-start-2` for `TodayRail`, `lg:col-start-2 lg:row-start-2` for Session) is used only from `lg` upward on labelled landmarks.
3. **Focus return on close / Escape:** `CustomizeDrawer` uses `components/ui/Drawer.jsx` (Radix Dialog + `useFocusRestore()`), returning focus to the Customize button on Escape, Close button, or backdrop click. Any expandable control inside a widget (such as the trap comparison panel in `DailyPickWidget`) also returns focus to its toggle button on Escape.
4. **Sticky rail stays bounded and never breaks stickiness:** Graduating `RailStats` and `WordPanel` into the Bento board leaves `TodayRail` with only `PlanPanel` and `FocusPanel`. It keeps `useFitsInView` with `exclude: "[data-rail-extra]"` and `bounded = sticky && detailOpen && full > room` so expanding a chip never drops stickiness and never clips shadows when it fits.
5. **No wrapping middle-dot separators:** Metadata pairs render on separate lines or inside `flex flex-wrap gap-x-3 gap-y-1` groups with no `·` separator characters that can wrap and hang at line ends.

## 5. Data model and database migration

### Core migration `0017_daily_session_daily_pick` (PR 2a)
Additive, backwards-compatible (expand-only) migration on `apps.core.models.DailySession`:
- `daily_pick = models.JSONField(null=True, blank=True)`

Shape stored in `daily_pick`:
- For a **trap**:
  ```json
  {
    "kind": "trap",
    "point_key": "trap:ff-actuellement",
    "headword": "actuellement",
    "meaning": "actuellement means currently",
    "title": "actuellement means currently",
    "explanation": "Actuellement means currently or at the moment: Actuellement, je travaille à Lyon. To say actually, in the sense of in fact, use en fait.",
    "pairs": [
      { "wrong": "actuellement", "right": "en fait", "lang": "fr" },
      { "wrong": "actually", "right": "currently", "lang": "en" }
    ],
    "reason": "new_trap"
  }
  ```
- For a **word**:
  ```json
  {
    "kind": "word",
    "point_key": "word:emprunter",
    "vocab_id": 142,
    "headword": "emprunter",
    "meaning": "to borrow",
    "pronunciation": "ɑ̃.pʁœ̃.te",
    "example": "J'emprunte deux livres par semaine.",
    "reason": "new_word"
  }
  ```

`pairs` are the trap's own pairs, passed through unchanged from `Trap.pairs` (the shape `data/traps_fr.json` uses and the traps loader validates): each is `{ "wrong", "right", "lang" }` with `lang` either `"fr"` or `"en"`. A structure trap may have no pairs. The widget renders `wrong` and `right` with `lang={pair.lang}` on both.

`DailySession.daily_pick` is populated in `sessions/builder.py` when the session is built (using `kept_targets` and saved `target_reasons`). For sessions created before migration `0017` (where `daily_pick is None`), `GET /api/core/home/` computes the pick once deterministically and saves it to `DailySession.daily_pick` via a single `update_fields=["daily_pick"]` write, so it stays frozen for the rest of the session day.

### User preferences (PR 2b, no migration)
`User.preferences["today_widgets"]` stores optional widget customization:
```json
{
  "order": ["daily_goal", "word_of_day", "rhythm", "readiness", "quick_ask"],
  "hidden": ["readiness", "quick_ask"]
}
```
Validated in `UserSerializer.validate_preferences` alongside existing `menu_position`:
- Allowed widget IDs (`TODAY_WIDGET_IDS`): `("daily_goal", "word_of_day", "quick_ask", "readiness", "rhythm")`.
- `None` resets to mode defaults.
- Otherwise must be a `dict` containing only optional `"order"` (unique valid IDs) and `"hidden"` (unique valid IDs). Unknown keys or widget IDs return HTTP 400. All other keys in `preferences` (such as `menu_position`) pass through untouched.

## 6. Backend API contract: `GET /api/core/home/`

- **Auth & language scope:** Requires authentication (`401` otherwise). French learners only (`404` when `target_language != "fr"`).
- **Read-only on sessions:** Never builds today's `DailySession` (a build may fetch the forecast; `GET /api/core/today/` builds it). It reads today's session if it exists and calls `mark_seen(user)`, but **never** stamps `DailySession.last_opened_at` (Ruling 6). When today's session does not exist yet, `daily_pick` is `null` and `daily_goal` and `rhythm` come from recorded rows only (non-session attempts, XP, streak, cards, reviews). The widget board renders without the pick in that case. Today calls `getHome()` only after `getToday()` resolves, so on a first visit the session is built once, by `/today/`.
- **No external calls:** Zero LLM, TTS, STT, or weather HTTP requests (pinned by a test that patches the forecast fetch and asserts it is never called).
- **Bounded queries:** Fixed query budget independent of target count or history size (pinned by `django_assert_num_queries` tests).

### PR 2a response shape
```json
{
  "date": "2026-12-22",
  "daily_goal": {
    "goal_minutes": 15,
    "estimated_minutes": 8,
    "activities_today": 5,
    "goal_reached": false
  },
  "rhythm": {
    "streak": 5,
    "longest_streak": 12,
    "srs_due": 12,
    "core_review": {
      "due": 6,
      "next_due_at": null,
      "has_practised": true,
      "open_review_id": null
    },
    "week_xp": 145,
    "week_days": [
      { "date": "2026-12-16", "active": true, "xp": 30 },
      { "date": "2026-12-17", "active": false, "xp": 0 },
      { "date": "2026-12-18", "active": true, "xp": 25 },
      { "date": "2026-12-19", "active": true, "xp": 20 },
      { "date": "2026-12-20", "active": true, "xp": 40 },
      { "date": "2026-12-21", "active": true, "xp": 15 },
      { "date": "2026-12-22", "active": true, "xp": 15 }
    ]
  },
  "daily_pick": {
    "kind": "word",
    "point_key": "word:emprunter",
    "vocab_id": 142,
    "headword": "emprunter",
    "meaning": "to borrow",
    "pronunciation": "ɑ̃.pʁœ̃.te",
    "example": "J'emprunte deux livres par semaine.",
    "reason": "new_word",
    "saved_to_srs": false
  }
}
```

`daily_pick` is `null` while today's session has not been built.

PR 2b extends this payload additively with `readiness` (from `build_report(user)` + weakest practised points) and `quick_ask` (structured descriptors from saved session targets/article + active agents without emojis).

### Exact calculation rules

**Daily goal (`estimated_minutes`)** is a pure function over the learner's current session day (starting at 03:00 local, matching `session_date(user)`). Goal target is `User.daily_goal_minutes` (default `15`). Fixed per-activity weights:

| Activity | Weight (minutes) | Source |
|---|---|---|
| Daily article reading (once at least 1 session question or non-skipped practice is submitted) | `2.0` | `DailySession.article_id` |
| Daily weather-only reading (no article, once started) | `1.0` | `DailySession.weather` |
| Daily session question answered | `1.0` each | `DailySession.answers` |
| Daily writing submitted (status != `"skipped"`) | `5.0` | `PracticeAnswer(kind="write")` |
| Daily speaking submitted (status != `"skipped"`) | `2.0` | `PracticeAnswer(kind="speak")` |
| Exam, dictation or pronunciation attempt today | `1.0` each | `Attempt(source in ("exam", "dictation", "pronunciation"))` |
| Lesson quiz, conjugation, grammar drill, flashcard, review, follow-up, chat correction or mini-game attempt today | `0.5` each | `Attempt` (other non-session sources) |

- `estimated_minutes = round(total_weight)`
- `goal_reached = estimated_minutes >= goal_minutes` (when `goal_minutes > 0`)
- `activities_today` = count of answered daily session items + non-skipped daily practice answers + non-session attempts today.

**Daily pick selection (frozen at build time in `DailySession.daily_pick`):**
1. First target in `kept_targets` with `kind == "trap"` and an active `Trap` record, using its saved `target_reasons` reason.
2. Otherwise first target in `kept_targets` with `kind == "word"`, enriched from `Vocabulary` (`language="fr"`, case-insensitive match on `french` or article-stripped form) for `pronunciation`, `example` and `vocab_id`, using its saved `target_reasons` reason.
3. Fallback when the session has no trap or word target: deterministic level-matched `Vocabulary` row for `effective_level(user)` seeded by `f"{user.pk}:{local_date}"`, with `reason: "at_your_level"`.
4. On read in `GET /api/core/home/`, `saved_to_srs` is checked live against `SRSCard` (`user=user`, matching `vocabulary_id` or `word_french` case-insensitively) so the Save button reflects current flashcard state while `reason` stays frozen.

## 7. Frontend components and UI/UX

### PR 2a components (`frontend/src/components/today/widgets/`)
- `WidgetBoard.jsx`: Renders the calm Bento grid (`grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3 md:auto-rows-fr`) with no internal mode caption above it. Uses `aria-label={t("today.widgets.label")}`.
- `DailyGoalWidget.jsx`: Minimal SVG progress ring (`stroke-accent` on `stroke-line-soft`, `stroke-ok` when goal reached; respects `prefers-reduced-motion`), approximate estimate (`"about 8 min"` / `"environ 8 min"`), goal line (`"Goal: 15 min"` / `"Goal reached"`), and three clickable bottom links: streak (`/progress`), practice review (`start("due")` / continue / weakest points with inline `role="status"` message on 409/error), and flashcards due (`/practice/srs`). The `role="status"` region stays mounted and in the accessibility tree while empty (never `display: none`), so the message is announced when it arrives.
- `DailyPickWidget.jsx`: Shows Word or Trap of the day with frozen reason on its own line, the pronunciation in the normal text face (a monospace face lacks IPA glyphs and misplaces combining marks), `AudioPlayButton`, 1-tap **"Save to flashcards"** button for words (`POST /api/progress/srs/cards/`, transitions to `"Saved"`, save error in an always-mounted `role="status"` region), expandable trap comparison (each pair's `wrong` struck through and `right` beside it, both with `lang={pair.lang}`; Escape returns focus to the toggle button), and **"Ask the assistant"** link (fixed prompt). Renders nothing when `daily_pick` is `null`.
- `RhythmWidget.jsx`: 7 local day dots with short weekday labels (`Intl.DateTimeFormat(lang, { weekday: "short" })`, full date + XP `aria-label` per day), active-days count, weekly XP total, and link to `/progress`.

### Slimmed `TodayRail` (PR 2a)
`TodayRail` holds only `PlanPanel` and `FocusPanel` (no longer calling `useHomeData`, `RailStats` or `WordPanel`). `HomePanels` remains untouched for `EnglishToday`.

### Live synchronization on Today (PR 2a)
`Today.jsx` calls `getHome()` once `getToday()` resolves (never in parallel), so the session is built once. When the learner answers a question or submits writing/speaking on Today, `Today.jsx` updates the local `daily_goal` estimate immediately (using the exact same fixed weights: `+1` per answered question, `+2` reading credit once per session on the first answer or non-skipped practice, tracked in one ref so two answers resolving before a re-render never credit it twice, `+5` write, `+2` speak) while `daily_pick.reason` never changes.

While `/core/home/` is loading, when it fails, or when it has no `daily_goal`, the header shows the existing `ReviewLine` (which loads `/core/review/` itself) so a learner can always start or continue a practice review from Today. Once home has loaded with `daily_goal`, the Daily Goal widget carries the review and the header does not (never both).

### PR 2b additions (follow-up PR)
- `CustomizeDrawer.jsx` (`ui/Drawer`, `side="right"` on `md`+, `side="bottom"` on phones), saving `{ ...user.preferences, today_widgets }` via `PATCH /api/users/me/`.
- `ReadinessWidget.jsx` backed by `build_report(user)` + weakest practised points.
- `QuickAskWidget.jsx` passing typed text via `navigate("/assistant", { state: { prompt } })` and updating `Assistant.jsx` to read `location.state?.prompt` first.
- Mode-aware defaults (`general`: `daily_goal`, `word_of_day`, `rhythm`; `exam`: `readiness`, `daily_goal`, `word_of_day`; `agentic`: `quick_ask`, `daily_goal`, `word_of_day`).

## 8. UI kit frames and visual verification

- Add `/core/home/` fixture in `frontend/src/kit/fixtures/core.js` using Camille's made-up data.
- PR 2a updates `today-fr` in the UI kit (`kitState.js`) so the board and slim rail appear at phone (`390`) and desktop (`1280`) widths; PR 2b adds `today-exam` and `today-agentic` frames in `frontend/src/kit/places/today.js`.
- Before opening each PR, capture headless screenshots at **320 px**, **1024 px**, and **1366 x 768** (day and night skies) and inspect them visually.

## 9. Constraints and verification gates

- Migration: `backend/apps/core/migrations/0017_daily_session_daily_pick.py` only (expand-only, nullable). Never run against `config.settings.local`.
- Full backend checks: `pytest`, `ruff check .`, `ruff format --check .`, `makemigrations --check --dry-run`.
- Full frontend checks: `npx vitest run --maxWorkers=2`, `npm run test:unit`, `npm run lint` (0 errors, no new warnings), `npm run build`, `npm run check:build`, `npm run kit:build`.
- Dash scan across all touched files (zero em-dash `U+2014` or en-dash `U+2013`).
- All new UI copy in both `en.json` and `fr.json` (French uses `"tu"`), zero emojis, no ruled/grid backgrounds.
- Domain specs updated in each PR: PR 2a updates `docs/specs/core.md` and `docs/specs/design-system.md`; PR 2b adds `docs/specs/users-auth.md` and `docs/specs/assistant.md`.
