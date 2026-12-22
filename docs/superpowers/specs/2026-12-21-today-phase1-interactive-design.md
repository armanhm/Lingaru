# Today page, phase 1: interactive rail, visible personalization and mobile focus

Date: 2026-12-21 · Status: approved for implementation (Phase 1 of 3)

## 1. Intent

Lingaru's backend learner model (`core`) already tracks per-point SM-2 strength, returning mistakes, traps and topic interests, and uses them to build each learner's daily session. On `/today`, however, most of that work is hidden or passive:

- The sidebar rail (`TodayRail`) shows the session plan, target chips and stats, but plan steps cannot jump to sections, target chips cannot be inspected or acted on, and two of the three stats (streak and TCF countdown) are plain text instead of links.
- The personalization rationale is buried at the bottom of the page inside the collapsed "How this was made" disclosure, so the top of Today gives no immediate sense of why this session was built for the learner.
- On narrow screens (`< lg`), the full rail stacks above the session, pushing the article and practice questions below the fold.
- Two separate review counters sit on Today ("items due for review" in `ReviewLine` and "Flashcards due" in `RailStats`) without clearly distinguishing practice-point review from vocabulary flashcards.

This spec defines **Phase 1** of a three-phase evolution of Today toward a smarter, more customizable home: making the existing Today experience interactive, transparent and mobile-friendly with one small additive migration (the saved target reasons, see section 3) and full fidelity to the Sky + Liquid Glass design system.

- **Phase 1 (this spec):** Interactive rail (`PlanPanel`, `FocusPanel`, `RailStats`), enriched read-only target metadata on `GET /api/core/today/`, 1-line personalization summary in the Today header, clearer review labels, and a compact mobile quick-jump bar that puts the session first on phones.
- **Phase 2 (later):** Modular Bento widget dashboard on Today, `/api/core/home/` aggregated endpoint, user-customizable widget layout in `User.preferences`, mode-aware defaults (`general`, `exam`, `agentic`, and rich `en` home), daily goal ring, personalized word/trap of the day, and quick-ask dock.
- **Phase 3 (later):** Unifying `MemoryNote` into daily session generation, live counts and recommendations on the four hub pages, and restyling `OnboardingModal` in the Sky system.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every step in `PlanPanel` jumps directly to its section on Today (article, weather, questions, writing, speaking), respecting `prefers-reduced-motion` and moving keyboard focus to the section.
- Every target chip in `FocusPanel` opens a compact inline detail card explaining *why* it is in today's session (returning mistake, due for review, weak point, new word, new trap), its current mastery percentage when practised, and direct links to its grammar topic (when mapped), dictionary entry (for words), or the AI assistant pre-filled with a tailored question.
- Every stat in `RailStats` is an interactive link: streak to `/progress`, flashcards due to `/practice/srs`, and TCF countdown to `/report` (or `/exam-prep` when no TCF target is set).
- Today's header surfaces a concise 1-line personalization cue derived strictly from real session data (returning mistakes, target points, and article topic), using on-sky text roles only (`text-fg`, Ruling 16).
- `ReviewLine` clearly names practice points (`practice point(s) due for review`) so learners immediately distinguish core review from SRS flashcards.
- On narrow screens (`< lg`), a compact single-row mobile plan bar (`MobilePlanBar`) sits directly above the session with progress and a jump button to the current step, while the full rail appears below the session so reading and exercises start above the fold.
- One additive database migration only (`DailySession.target_reasons`, see section 3), no new external API calls, and no bloat to the desktop sticky rail height (still fits on 1280 x 800 and 1366 x 768 when collapsed).

**Non-goals (deferred to Phases 2 and 3)**
- Replacing the Today session layout with a Bento widget board or adding a widget customization drawer.
- Adding a new `/api/core/home/` aggregation endpoint or changing English Today's data sources.
- Changing how `DailySession` is built (beyond saving each target's reason) or integrating `MemoryNote` into nightly generation.

**Anti-goals**
- Fabricated personalization copy when a session has no returning mistakes, targets or named topic.
- Floating popovers inside the sticky rail that clip on 320 px viewports.
- Off-sky text roles (`text-fg-2`, `text-fg-3`, `text-accent`, `text-accent-strong`) in Today's `<header>` (violates Ruling 16).
- Emoji, em-dashes, or en-dashes in UI copy, docs or tests.

## 3. Backend contract change

`GET /api/core/today/` keeps its existing shape. Each object in `targets` retains `key`, `label_fr`, `label_en`, and `kind`, and gains four additive, read-only fields:

```json
{
  "key": "grammar.passe-compose-etre",
  "label_fr": "passer avec être",
  "label_en": "passer with être",
  "kind": "grammar",
  "grammar_slug": "passe-compose-etre",
  "attempts": 6,
  "strength": 0.42,
  "reason": "came_back"
}
```

- `grammar_slug`: `point.grammar_topic.slug` when the `MapPoint` is linked to a `GrammarTopic`, otherwise `null`.
- `attempts`: integer count from `LearnerPointState` for `(session.user, point)`, or `0` if unseen.
- `strength`: `round(state.strength, 2)` when `attempts > 0`, otherwise `null`.
- `reason`: the reason the ranking gave the target when the session was built, saved in the new `DailySession.target_reasons` JSON field (point key to reason; migration `core/0016_daily_session_target_reasons`). A reason worked out from the live `LearnerPointState` would change as the learner answers today's questions (a new word answered wrong would start saying `came_back`, and the chips would no longer match `returning_mistakes`), so the owner chose to save it. This replaces the earlier "no migrations" constraint. For a session built before the migration (empty dict) or a target missing from it, the reason falls back to the live computation, one of:
  - `"came_back"` when `attempts > 0` and `current_mistake_weight(state, now) >= CAME_BACK_MIN_WEIGHT`
  - `"due"` when `attempts > 0`, not `came_back`, and `state.due_at <= now`
  - `"weak"` when `attempts > 0` and neither of the above
  - `"new_trap"` when `attempts == 0` and `kind == "trap"`
  - `"new_word"` when `attempts == 0` and `kind == "word"`
  - `"new"` for any other unseen point

Query budget: `session.targets.select_related("grammar_topic")` plus a single `LearnerPointState.objects.filter(user_id=..., point_id__in=...)` lookup (zero N+1 queries; skipped when `targets` is empty).

## 4. Frontend behaviour

### 4.1 Header personalization summary (`Today.jsx`, `lib/todaySummary.js`)
Under `TodayGreeting` (inside `<header>`, rendered in `text-fg`), show one concise line built by `sessionReasonLine(t, { returningMistakes, targets, topicPhrase })`:
- Returning mistakes + topic: `"Tailored for you: 2 returning mistakes and a culture read."`
- Returning mistakes only: `"Tailored for you: 2 returning mistakes to revisit."`
- Focus points + topic (no returning mistakes): `"Tailored for you: 3 focus points and a culture read."`
- Focus points only: `"Tailored for you: 3 focus points at your level."`
- Topic only: `"Tailored for you: a culture read at your level."`
- None of the above: omitted (never rendered empty).

### 4.2 Interactive `PlanPanel` and `MobilePlanBar`
- `PlanPanel` builds rows via a shared helper (`buildPlanRows`) where each row carries `targetId` matching Today's section element IDs (`today-read`, `today-weather`, `today-practice`, `today-<kind>-<id>`).
- Each row is a full-width anchor `<a href="#<targetId>">` inside the `<li>` (`aria-current="step"` stays on `<li>`). Clicking prevents abrupt hash jumps when the element exists, calls `scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })`, and focuses the target section (`tabIndex={-1}` on `<section>`).
- On `< lg` screens, `MobilePlanBar` (`lg:hidden`) renders directly above the session column as a single compact glass bar showing the progress bar, the current step label and progress (or done state), and a button/link jumping straight to the current step's section.
- The session column comes first in the DOM and `TodayRail` after it, so DOM order follows the narrow-screen order, session first (WCAG 2.4.3 and 1.3.2): below `lg` phone learners see `MobilePlanBar` and the reading/questions immediately, then the rail. From `lg` the grid places the rail in the left column (`lg:col-start-1 lg:row-start-1`) and the session in the right one (`lg:col-start-2 lg:row-start-1`); the rail is a labelled complementary landmark (`aside`) placed left, after the session in tab order. No CSS `order` is used.

### 4.3 Interactive `FocusPanel`
- Each target chip in `FocusPanel` renders as a `<button type="button" aria-expanded={selected} aria-controls={detailId}>` inside its `<li>` (preserving `lang="fr"` on both the list item and label text).
- Clicking a chip toggles an inline detail block inside `FocusPanel` (and clicking again or pressing `Escape` closes it; `Escape` gives focus back to the chip that opened the card, even when focus was on a link inside it). Only one target is expanded at a time.
- Opening a detail never drops the rail's stickiness: `TodayRail` measures whether it fits with the detail closed (the card carries `data-rail-extra` and `useFitsInView` leaves it out), and only when an open detail makes a sticky rail taller than its room is the rail bounded to that room (`max-height`, its own scroll), so the card the learner just opened stays in view and the rail's last panel stays in reach; a rail that still fits with the detail open is left whole, so no panel's glass shadow is clipped. A detail whose target leaves the session closes, and the rail is told.
- The detail block shows:
  - English gloss (`label_en`) when present and distinct from `label_fr`.
  - Localized reason string for `point.reason` and mastery percentage (`Math.round(point.strength * 100)%`) when `strength !== null`, on two short lines (a column, no separator), so no separator can be left hanging at the end of a line at any width.
  - Action links:
    - Grammar guide (`/grammar/topics/<grammar_slug>`) when `grammar_slug` is present.
    - Dictionary lookup (`/dictionary?word=<label_fr>`) when `kind === "word"`.
    - Ask the assistant (`/assistant?prompt=<encoded prompt>`) always.

### 4.4 Interactive `RailStats` and clarified review labels
- `RailStats` makes all three stats clickable links with `GLASS_FOCUS` and hover underline:
  - Streak -> `/progress`
  - Flashcards due -> `/practice/srs`
  - TCF exam countdown -> `examTo` prop (default `/report`; `TodayRail` passes `/report` for TCF learners and `/exam-prep` otherwise)
- `ReviewLine` locales distinguish core practice review from SRS flashcards:
  - EN: `"{{count}} practice point due for review"` / `"{{count}} practice points due for review"`
  - FR (using "tu"): `"{{count}} point d'exercice à revoir"` / `"{{count}} points d'exercice à revoir"`

## 5. Constraints and accessibility

- All new UI strings exist in both `frontend/src/locales/en.json` and `frontend/src/locales/fr.json` (French uses "tu").
- No em-dashes, en-dashes, or emojis anywhere.
- WCAG AA contrast preserved across all sky phases; Today's `<header>` uses only `text-fg` and `text-link-sky`.
- Keyboard navigation works cleanly (Escape closes expanded target detail, Enter/Space activates plan jump links and target buttons, focus moves to jumped section).
- Reduced motion respected on scroll navigation.
- Works cleanly at 320 px width.
