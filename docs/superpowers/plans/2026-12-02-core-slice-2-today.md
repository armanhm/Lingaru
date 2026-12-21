# Lingaru core, slice 2: the first nightly sessions and the Today page. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every learner of French finds a personal session on a new Today page each morning. It is built overnight from today's news, the weather in their city and their own recurring mistakes, and it is reached from a dashboard widget, the navigation and the News front page.

**Architecture:**
- **Backend.** A `DailySession` model and a session builder live in `apps.core`, plus a small weather service in `services/weather`. An hourly Celery beat task builds sessions for learners whose local time is 03:00 to 05:59. One AI call per learner writes the questions, checked with the assistant's quiz validator, with a fallback built from existing content.
- **Answers.** They are checked on the server and recorded through slice 1's `record_attempt`.
- **Frontend.** Pages become lazy-loaded routes first. Then come a `/today` sheet, a dashboard widget, a nav item, settings fields and a note on the News front page.

**Tech Stack:** Django 6 + DRF, Celery beat, `httpx` (installed today only as a dependency of the AI clients; Task 2 pins it in `backend/requirements.txt` as `httpx==0.28.1`), pytest-django; React 19 + Vite + Vitest, i18next, the Cahier kit.

**Spec:** `docs/superpowers/specs/2026-12-02-core-slice-2-today-design.md` (umbrella: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md`)

## Global Constraints

- **Test environment.** Tests never call the real AI, weather or geocoding services. HTTP is mocked, and the LLM router is patched. Backend commands run from `backend/` as `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test /Users/arman/PycharmProjects/Lingaru/.claude/worktrees/deps/backend/.venv/bin/python -m pytest`.
- **Lint.** CI runs `ruff check .` and `ruff format --check .` in `backend/`. Use the system ruff at `/Library/Frameworks/Python.framework/Versions/3.14/bin/ruff`.
- **Frontend checks.** `npm test`, `npm run lint` (0 errors), `npm run build`, `npm run check:build`.
- **Who gets the core.** The core serves learners of French only (`target_language == "fr"`). Learners of English get no session, no widget, no nav item and no News note. The API answers them with 404.
- **AI budget.** At most 1 AI call per learner per night and at most 30 AI calls per UTC night in total. Over budget, a learner gets the fallback.
- **Session.** 8 questions; questions kinds are only `mcq`, `true_false`, `short`. Fewer than 5 valid AI questions counts as an AI failure.
- **Article reuse.** No article twice for the same learner within 14 days.
- **Active learner.** A learner who recorded an attempt or opened `GET /api/core/today/` in the last 14 days.
- **Level.** `proficiency_level` when set and not `"unsure"`. Otherwise one level below `target_level`, never below A1.
- **Timezone.** Default timezone `Europe/Paris`. Sessions are built when the learner's local time is 03:00 to 05:59 and no session exists for their local date.
- **Recording answers.** New attempt source `core_session`. Ref `session:<session id>:<item id>`. Skill `reading` for questions about the article, otherwise `structures`.
- **Privacy.** Only the city name and coordinates go to Open-Meteo; nothing else about the learner.
- **Copy and design.**
  - No emoji anywhere (owner rule).
  - Cahier semantic tokens, no ruled or grid backgrounds, no shadows.
  - Drawn icons or none.
  - `lang="fr"` on French text.
  - Every string in `frontend/src/locales/en.json` and `fr.json`.
- **House rules.**
  - No em-dash characters (U+2014) in code, copy, docs or commits.
  - Conventional Commits; commit trailer `Co-Authored-By: <your model> <noreply@anthropic.com>`.
  - The repo is public: test users use `@example.com`.

## Review Focus

1. **A learner with no city, or the weather service down or slow.** The session is built without the weather part, the step log says why, and the page hides the section. Pinned in Tasks 3 and 6.
2. **The AI returns junk, too few valid questions, or raises.** The learner still gets a full fallback session of 8 questions, and nothing 500s. Pinned in Tasks 5 and 6.
3. **Timezones at the edges.** For learners at UTC+13, UTC-11 and across a daylight-saving change, the "local date" is right, and a second run in the same local night does not build a second session. Pinned in Task 6.
4. **Answering.**
   - The client never receives a correct answer before answering.
   - Answering the same item twice keeps one attempt and returns the same result.
   - An unknown item or another learner's session gives 404.

   Pinned in Task 7.
5. **Learners of English.** `GET /api/core/today/` returns 404 and builds nothing. No widget, nav item or News note appears. Pinned in Tasks 7 and 8.

## Not in this slice

- Learner-model weights, the feedback signal, review sessions and traps (slice 3).
- Follow-up questions (slice 4).
- The TCF report (slice 5).
- Books, role plays, games (slice 6).
- Per-level article rewriting.
- Redesigning the rest of the dashboard.

---

### Task 1: Lazy-load the pages (issue #81)

**Files:**
- Modify: `frontend/src/App.jsx`
- Test: `frontend/src/__tests__/App.lazy.test.jsx` (or next to the existing App tests if they exist)

**What to do:** Import every page under `src/pages/` with `React.lazy`, except `Login`, `Register` and `NotFound`, which stay eager. Wrap the routed outlet in one `Suspense`. Its fallback is a quiet `role="status"` line using the existing loading string, centred, with no animation. The shell (`Layout`, `ColumnPage`) stays eager.

- [ ] **Step 1: Write the failing test.** `renders a lazy page after the suspense fallback`: render the router at `/topics` with the API mocked. Assert the status fallback appears, then the Topics title.
- [ ] **Step 2: Run it**, expect FAIL (no fallback rendered).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run build`, `npm run check:build`. Record the main chunk's gzipped size before and after in the report. The main chunk must now be under the 329,711-byte allowance.
- [ ] **Step 5: Commit**: `perf(frontend): load pages on demand (#81)`

### Task 2: Learner city and timezone

**Files:**
- Modify: `backend/apps/users/models.py` (add fields) and a migration; `backend/apps/users/serializers.py` (`UserSerializer`); `backend/requirements.txt` (add `httpx==0.28.1`).
- Create: `backend/services/weather/__init__.py`, `backend/services/weather/geocoding.py`.
- Test: `backend/apps/users/tests/test_city_timezone.py`, `backend/services/weather/tests/test_geocoding.py`.

**Interfaces:**
- **Produces:**
  - New `User` fields:
    - `city` (CharField 120, blank);
    - `city_lat`, `city_lon` (FloatField, null);
    - `timezone` (CharField 64, default `"Europe/Paris"`).
  - `UserSerializer` exposes `city` and `timezone` as writable, and `city_lat`, `city_lon` as read-only.
  - `geocode_city(name: str) -> tuple[float, float, str] | None` in `services/weather/geocoding.py`:
    - calls `GET https://geocoding-api.open-meteo.com/v1/search` with `name`, `count=1`, `language=fr`;
    - uses a timeout of 5 s;
    - returns `(lat, lon, display name)`, or `None` on no result or any error.

**Rules:**
- **Setting the city.** PATCHing `/api/users/me/` with a non-empty `city` geocodes it.
  - Not found: 400 `{"city": ["City not found."]}`.
  - Found: the display name is saved as `city`, along with the coordinates.
- **Clearing the city.** An empty `city` clears the coordinates.
- **Timezone.** Must be in `zoneinfo.available_timezones()`, otherwise 400.

- [ ] **Step 1: Tests**:
  - `test_patch_city_geocodes_and_saves` (mock `geocode_city` to return `(45.76, 4.84, "Lyon")`);
  - `test_unknown_city_is_400`;
  - `test_empty_city_clears_coordinates`;
  - `test_invalid_timezone_is_400`;
  - `test_default_timezone_is_paris`;
  - `test_geocode_parses_first_result` and `test_geocode_returns_none_on_error_or_empty` (mock `httpx.get`).
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/users services/weather` tests and ruff.
- [ ] **Step 5: Commit**: `feat(users): city and timezone for the daily session`

### Task 3: The weather bulletin

**Files:**
- Create: `backend/services/weather/forecast.py`, `backend/services/weather/bulletin.py`.
- Test: `backend/services/weather/tests/test_forecast.py`, `test_bulletin.py`.

**Interfaces:**
- **Produces:**
  - `fetch_forecast(lat: float, lon: float, tz: str, day: date) -> dict | None`:
    - calls `GET https://api.open-meteo.com/v1/forecast` with `latitude`, `longitude`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `timezone=tz`, `start_date=end_date=day`, and a 5 s timeout;
    - returns `{"code": int, "high": float, "low": float}`, or `None` on any error;
    - caches in the Django cache for 6 h under `weather:<lat 2dp>:<lon 2dp>:<day>`.
  - `weather_bulletin(forecast: dict, city: str) -> dict`, returning:
    - `{"condition": str, "text_fr": str, "text_en": str, "words": [{"fr": str, "en": str}, x3]}`.

**Condition groups (WMO codes)** are fixed:
- `clear` 0-1;
- `cloudy` 2-3;
- `fog` 45, 48;
- `drizzle` 51-57;
- `rain` 61-67 and 80-82;
- `snow` 71-77 and 85-86;
- `storm` 95-99;
- anything else is `cloudy`.

**The bulletin.**
- `text_fr` is two templated sentences, e.g. `"À Lyon aujourd'hui, il pleut. Il fera entre 4 et 9 degrés."`; temperatures are rounded.
- `text_en` is the matching English.
- The words are three per condition, from a fixed table in `bulletin.py`. For example, rain gives `la pluie / rain`, `un parapluie / an umbrella`, `il pleut / it is raining`.
- Write the 7 French and English sentence templates and the 7 word lists in that file.

- [ ] **Step 1: Tests**:
  - each condition group maps its codes;
  - `test_bulletin_rounds_and_names_city`;
  - `test_unknown_code_is_cloudy`;
  - `test_fetch_forecast_parses_daily` (mocked);
  - `test_fetch_forecast_none_on_timeout` (mock raising `httpx.TimeoutException`);
  - `test_fetch_forecast_uses_cache` (a second call makes no request).
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests and ruff.
- [ ] **Step 5: Commit**: `feat(weather): forecast and a French weather bulletin`

### Task 4: The DailySession model, targets and the article

**Files:**
- Modify: `backend/apps/core/models.py` (add `DailySession`; add `("core_session", ...)` to `SOURCE_CHOICES`), plus a migration.
- Create: `backend/apps/core/sessions/__init__.py`, `backend/apps/core/sessions/selection.py`.
- Test: `backend/apps/core/tests/test_session_selection.py`.

**Interfaces:**
- **Produces:**
  - `DailySession` with fields:
    - `user` (FK, CASCADE, related_name `daily_sessions`);
    - `date` (DateField: the learner's local date);
    - `status` (CharField 10, choices `full`, `fallback`);
    - `article` (FK `discover.DiscoverCard`, null, SET_NULL);
    - `weather` (JSONField, null: the bulletin dict);
    - `items` (JSONField: a list of item dicts, see Task 5);
    - `targets` (M2M `MapPoint`, blank);
    - `steps` (JSONField: a list of `{"step": str, "detail": str}`);
    - `built_at` (auto_now_add);
    - `last_opened_at` (DateTimeField, null).

    Unique on `(user, date)`. `db_table "core_daily_sessions"`.
  - `learner_level(user) -> str`, following the global level rule.
  - `choose_targets(user, now) -> list[MapPoint]`:
    - up to 3 points with mistakes in the last 30 days, ordered by fewest correct-since-last-mistake, then most mistakes; reuse slice 1's grouping logic from `apps/core/views.py` by extracting it into a function in `apps/core/mistakes.py` if needed;
    - then up to 3 `word` points at the learner's level (`cefr_level` == level) with no attempt by this learner, chosen by lowest `frequency_rank`.
  - `choose_article(user, targets, now) -> DiscoverCard | None`:
    - French news cards not expired and not used in the learner's sessions of the last 14 days;
    - cards whose `content_json["article_fr"]` or key vocabulary contains a target word's `label_fr` come first;
    - otherwise the newest.

- [ ] **Step 1: Tests**:
  - `test_level_uses_proficiency_then_one_below_target` (B2 target with "unsure" gives B1; A1 target with empty gives A1);
  - `test_targets_prefer_unrepaired_mistakes`;
  - `test_targets_fill_with_unseen_words_at_level`;
  - `test_article_skips_recently_used`;
  - `test_article_prefers_one_with_a_target_word`;
  - `test_no_article_returns_none`;
  - `test_one_session_per_user_and_date` (IntegrityError).
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement** and make the migration.
- [ ] **Step 4: Run** `apps/core` and ruff; `makemigrations --check`.
- [ ] **Step 5: Commit**: `feat(core): daily sessions, targets and article choice`

### Task 5: Writing the questions (AI) and the fallback

**Files:**
- Create: `backend/apps/core/sessions/items.py`, `backend/apps/core/sessions/prompts.py`.
- Test: `backend/apps/core/tests/test_session_items.py`.

**Interfaces:**
- **Consumes:**
  - `create_llm_router()` from `services.llm.factory`;
  - `_validate_quiz_question` from `apps/assistant/blocks.py` (import it; if it is private, add a public alias `validate_quiz_question` there);
  - `MapPoint`.
- **Produces:**
  - **The item dict:** `{"id": "q1".."q8", "kind": "mcq"|"true_false"|"short", "prompt": str, "options": list[str] (mcq only), "correct": str|bool, "explanation": str, "points": [map point keys], "skill": "reading"|"structures"}`.
  - `write_items_with_ai(targets, article, level) -> tuple[list[dict], list[dict]] | None`:
    - returns `(items, examples)`; each example is `{"fr": str, "en": str, "point": key}` (3 of them);
    - returns `None` on any exception, unparseable output, or fewer than 5 valid items;
    - makes exactly one `router.generate` call;
    - the prompt (in `prompts.py`) asks for JSON with 8 questions and 3 examples, gives the targets (key, French label, kind), the article's French text cut to 2,000 characters and its key vocabulary, and the level, and asks each question to name the target key it practises and whether it is about the article.
  - `fallback_items(targets, article, user) -> list[dict]` returns exactly 8 items, or as many as exist, taken in this order:
    1. `GrammarDrillItem`s of grammar targets, as `short`, or `mcq` when the drill item has options;
    2. lesson `Question`s with `type` `mcq` or `fill_blank` whose normalized correct answer is a target word;
    3. the article's key vocabulary as `short` "Translate: <fr>" items;
    4. random French `Question`s at the learner's level.

    It never repeats an item.

- [ ] **Step 1: Tests** (router patched):
  - `test_ai_items_are_validated_and_tagged` (a fixed JSON reply with 8 questions, one invalid, gives 7 items with points and skills);
  - `test_ai_too_few_valid_returns_none` (4 valid);
  - `test_ai_exception_returns_none`;
  - `test_ai_garbage_returns_none`;
  - `test_one_router_call`;
  - `test_fallback_prefers_grammar_drills_then_questions_then_vocabulary`;
  - `test_fallback_gives_eight_without_targets_or_article` (random level questions only);
  - `test_items_never_include_more_than_eight`.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests and ruff.
- [ ] **Step 5: Commit**: `feat(core): session questions from the AI, with a fallback`

### Task 6: Building sessions, the nightly task and the budget

**Files:**
- Create: `backend/apps/core/sessions/builder.py`, `backend/apps/core/tasks.py`, `backend/apps/core/management/commands/build_sessions.py`.
- Modify: `backend/config/settings/base.py`: add the beat entry `"core-build-due-sessions": {"task": "core.build_due_sessions", "schedule": crontab(minute=5)}` (hourly).
- Test: `backend/apps/core/tests/test_session_builder.py`.

**Interfaces:**
- **Produces:**
  - `build_session(user, local_date, *, allow_ai: bool = True) -> DailySession`. It is idempotent: it returns the existing session for `(user, local_date)`, and an `IntegrityError` race returns the winner. Its steps:
    1. targets (step "Chose N of your recurring mistakes: ..." or "No recurring mistakes yet");
    2. article (step "Picked '<title>' because it uses <word>" or "Picked the newest article");
    3. weather if the learner has coordinates (step "Weather in <city>: <condition>, <low>-<high> °C", or "No city set" / "Weather unavailable");
    4. items via AI when `allow_ai` and the budget allows (step "Wrote 8 questions"), else the fallback (step "Used saved questions (<reason>)"), where reason is `AI unavailable`, `budget reached`, or `on demand`;
    5. save with `status` `full` or `fallback`.
  - `local_now(user) -> datetime` in the learner's zone; an invalid zone falls back to `Europe/Paris`.
  - `is_active(user, now) -> bool`, following the global rule.
  - Budget helpers `take_ai_budget(now) -> bool`: a cache counter keyed by the UTC date, capped at 30.
  - Celery `@shared_task(name="core.build_due_sessions")` `build_due_sessions()`:
    - for each active French learner whose local hour is 3, 4 or 5 and who has no session for the local date, calls `build_session`;
    - each learner runs in its own try/except, logged;
    - returns `{"built": n, "failed": n}`.
  - Command `python manage.py build_sessions [--user USERNAME] [--no-ai]` builds today's session for one learner or all active ones, ignoring the hour window, and prints the step logs.

- [ ] **Step 1: Tests** (AI and weather patched):
  - `test_build_is_idempotent`;
  - `test_full_session_when_ai_succeeds`;
  - `test_fallback_when_ai_fails_with_reason_in_steps`;
  - `test_fallback_when_budget_reached` (31st learner);
  - `test_no_city_session_has_no_weather_and_says_so`;
  - `test_weather_down_session_still_built`;
  - `test_due_task_builds_only_in_local_03_to_06` (freeze time; learners in `Pacific/Kiritimati`, `Pacific/Pago_Pago`, `Europe/Paris`);
  - `test_due_task_skips_inactive_and_english_learners`;
  - `test_second_run_same_night_builds_nothing`;
  - `test_dst_change_night_builds_once` (`Europe/Paris` on 2026-03-29);
  - `test_one_learner_failure_does_not_stop_others`.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core` and the full backend suite once; ruff.
- [ ] **Step 5: Commit**: `feat(core): build daily sessions nightly within a budget`

### Task 7: The Today API, answers and the News flag

**Files:**
- Modify: `backend/apps/core/views.py`, `urls.py`, `serializers.py`; `backend/apps/discover/views.py` (`NewsListView`) and its serializer.
- Test: `backend/apps/core/tests/test_today_api.py`, `backend/apps/discover/tests/test_news_today_flag.py`.

**Interfaces:**
- **Consumes:** `build_session`, `local_now` (Task 6); `record_attempt` (slice 1).
- **Produces:**
  - **`GET /api/core/today/`** (authenticated).
    - Learners of English get 404.
    - Otherwise it gets or builds (with `allow_ai=False`) the session for the learner's local date and sets `last_opened_at`.
    - Response: `{"id", "date", "status", "minutes", "article": {"id","title","article_fr","article_en","key_vocabulary"} | null, "weather": {...} | null, "items": [...], "examples": [...], "steps": [...], "answered": int, "total": int, "score": int, "targets": [{"key","label_fr","label_en","kind"}], "returning_mistakes": int}`.
    - Each item drops `correct` and `explanation` until it is answered. Then it carries `"answer": {"given", "correct", "expected", "explanation"}`.
    - `minutes` = 2 if article + 1 if weather + 1 per item.
    - `returning_mistakes` = the number of targets that came from mistakes.
  - **`POST /api/core/today/answer/`** with `{"item_id": str, "answer": str|bool}`.
    - An unknown item gives 404.
    - The answer is checked on the server: `mcq` and `short` compare normalized text (lowercase, accents kept, trimmed, a final period ignored); `true_false` compares a boolean.
    - It records through `record_attempt(user, source="core_session", source_ref=f"session:{id}:{item_id}", skill=item.skill, is_correct, score 1.0/0.0, prompt, user_answer, expected_answer, points=<MapPoints for item.points>)`.
    - Response: `{"correct", "expected", "explanation", "answered", "total", "score"}`.
    - Answering the same item again returns the first result and records nothing new.
  - **The News flag.** Each article in the `NewsListView` response gets `"in_today_session": bool`. It is true for the article of the requesting learner's session for their local date. This costs one extra query, not one per article.

- [ ] **Step 1: Tests**:
  - `test_today_builds_fallback_on_demand`;
  - `test_today_returns_existing_session`;
  - `test_items_hide_answers_until_answered`;
  - `test_answer_records_attempt_with_ref_and_points`;
  - `test_answer_twice_keeps_one_attempt_and_same_result`;
  - `test_unknown_item_is_404`;
  - `test_cannot_answer_another_users_session` (404);
  - `test_english_learner_gets_404_and_nothing_built`;
  - `test_anonymous_is_401`;
  - `test_minutes_and_returning_mistakes`;
  - `test_short_answer_normalization` ("Il pleut." equals "il pleut");
  - `test_news_list_flags_todays_article_only_for_its_learner`;
  - `test_news_list_query_count_unchanged_plus_one`.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core apps/discover` and the full backend suite once; ruff.
- [ ] **Step 5: Commit**: `feat(core): the Today API and answers`

### Task 8: The Today page, the widget and the nav item

**Files:**
- Create:
  - `frontend/src/pages/Today.jsx`;
  - `frontend/src/components/core/TodayWidget.jsx`;
  - `frontend/src/components/core/SessionQuestion.jsx`;
  - one new drawn icon `HomeIcon` in `frontend/src/components/icons/defs.js` (pen-line house in the kit's style, with its icon test);
  - tests in `frontend/src/pages/__tests__/Today.test.jsx` and `frontend/src/components/__tests__/TodayWidget.test.jsx`.
- Modify:
  - `frontend/src/api/core.js`: `getToday()`, `answerToday(itemId, answer)`;
  - `frontend/src/App.jsx`: a lazy `/today` route outside `ColumnPage`, like the other sheets;
  - `frontend/src/components/Layout.jsx`: a new first nav item `{ to: "/today", labelKey: "nav.today", icon: navIcon(TodayIcon) }`; the Dashboard item switches to `HomeIcon`;
  - `frontend/src/lib/modeConfig.js`: add `"/today"` to every mode's `visible` list;
  - `frontend/src/pages/Dashboard.jsx`: render `<TodayWidget />` first;
  - the locales.

**What the learner sees:**

- **The Today page** (a `Sheet`):
  - `SheetTitle` "Aujourd'hui", with the French date as its note (`lang="fr"`) and a weather line beneath it when weather exists.
  - **"Read"** (`SheetHeading`): the article title, `Prose` French text, `TranslationToggle` with the English, and the key vocabulary as a `RuledList`.
  - **"The weather"**: the bulletin's `text_fr` with `TranslationToggle`, and its three words.
  - **"Practice"**: the questions in order via `SessionQuestion`.
    - `mcq` shows buttons; `true_false` shows Vrai / Faux; `short` shows an input and a submit button.
    - After answering, the question shows the given answer: struck through in `err` with the right answer beside it in `ok` when wrong, or a tick (`CheckIcon`) when right. The explanation goes underneath in `fg-2`.
  - **The examples**, as kit `Example` lines.
  - **"How this was made"**: a `details` element, closed by default, listing the steps as a `RuledList`.
  - **Score line**: when every item is answered, "8 of 8 answered, 6 right" in red pen.
  - **States:** loading is `role="status"`; an error is one sentence plus Retry with `useRetryFocus`; for learners of English the route redirects to `/dashboard`.
- **The widget** (dashboard, French learners only): a bordered `bg-sheet` block with:
  - "Aujourd'hui" and the minutes;
  - the article title and the weather condition word;
  - "<n> of your mistakes come back" when `returning_mistakes > 0`;
  - one Start link to `/today`.
  - When some are answered: "<a> of <t> answered". When done: the score.
  - It renders nothing on error, and nothing for learners of English.
- **Copy, all with `_one`/`_other` plurals where counts appear:**
  - nav "Today" / "Aujourd'hui";
  - headings "Read" / "Lire", "The weather" / "La météo", "Practice" / "Exercices", "How this was made" / "Comment cette séance a été préparée";
  - Start "Start" / "Commencer".

- [ ] **Step 1: Tests**:
  - `renders article, weather, questions and steps`;
  - `hides the weather section when weather is null`;
  - `answers an mcq and shows the correction`;
  - `answers a short question by submit`;
  - `shows the score when all answered`;
  - `error shows Retry and retry focuses the title`;
  - `redirects learners of English`;
  - widget: `shows minutes, title, returning mistakes and Start`, `shows progress and score`, `renders nothing for learners of English or on error`;
  - nav: `Today is the first item in every mode`;
  - icon: the HomeIcon test like the others.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`, `npm run check:build`.
- [ ] **Step 5: Commit**: `feat(core): the Today page and its dashboard widget`

### Task 9: City and timezone settings, timezone detection, the News note

**Files:**
- Modify:
  - `frontend/src/pages/Settings.jsx` (the profile tab: a City text field and a Timezone select);
  - `frontend/src/contexts/AuthContext.jsx` (or wherever the user loads);
  - `frontend/src/components/news/FrontPage.jsx`;
  - the locales.
- Test: `frontend/src/pages/__tests__/Settings.city.test.jsx`, `frontend/src/components/__tests__/FrontPage.today.test.jsx`, `frontend/src/contexts/__tests__/timezone.test.jsx`.

**What to do:**

- **Settings.**
  - **City field**: saving PATCHes `city`, and the server's 400 shows "City not found" / "Ville introuvable" under the field.
  - **Timezone select**: lists `Intl.supportedValuesOf("timeZone")` with the current value selected.
  - The tab gets no emoji and no restyle.
- **Timezone detection.**
  - When the user loads, the app reads `Intl.DateTimeFormat().resolvedOptions().timeZone`.
  - It PATCHes `timezone` only if the server value is still the default `Europe/Paris`, the detected zone differs, and `localStorage["lingaru-tz-detected"]` is unset.
  - It then sets that flag, so a learner who picks a zone by hand is never overridden. Storage is wrapped in try/catch.
- **The News note.** The front page shows a small red-pen `Mark`-style note "dans ta séance du jour" (`lang="fr"`, the same in both interface languages) on the story with `in_today_session`. It links to `/today`.

- [ ] **Step 1: Tests**:
  - `saves the city`;
  - `shows city not found`;
  - `saves the timezone`;
  - `detects and saves the timezone once`;
  - `never overrides a chosen timezone`;
  - `shows the today note only on the flagged story`.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`, `npm run check:build`.
- [ ] **Step 5: Commit**: `feat(core): city, timezone and the News link to today's session`

### Task 10: Docs and the PR text

**Files:**
- Modify: `docs/specs/core.md`: sessions, the builder steps, the budget, the API, the fallback.
- Modify: `docs/wiki/Lingaru-Core.md`: what a learner gets each morning.
- Modify: `docs/wiki/Deployment-and-Operations.md`: celery beat must run; `build_sessions --user` for a manual check; Open-Meteo needs outbound HTTPS.
- Modify: `docs/design/versions/v2-cahier/README.md`: a "Lingaru core, slice 2: Today" entry with screenshots the controller provides.
- Create (uncommitted, in the plan workspace): `slice-2-pr-body.md`.

- [ ] **Step 1: Write the docs.** No em-dash characters; every command named exists.
- [ ] **Step 2: Commit**: `docs(core): daily sessions and the Today page`
