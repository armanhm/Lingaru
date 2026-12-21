# Sky redesign foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Cahier paper look with direction B: a sky background that follows the learner's real time and weather, frosted-glass panels, one typeface, a five-place glass menu, and a redesigned Today page that becomes everyone's home.

**Architecture:** A small Django endpoint gives sunrise, sunset and hourly weather codes for the learner's city. A pure JS function turns (now, sun times, weather) into a phase and a weather group; a provider sets `data-sky-phase`, `data-sky-weather` and the `.dark` class on `<html>`, and generated CSS gives each combination its colours. Kit components and a glass sheet make every existing page fit in; Today and four hub pages are built for the new look.

**Tech Stack:** Django 6 + DRF, React 19 + Vite + Tailwind 4, the token pipeline (`frontend/src/design/tokens.json` → `frontend/scripts/tokens/build.mjs` → `tokens.css`), vitest, `node --test` for `src/lib/*.test.js` and `scripts/**`.

**Spec:** `docs/superpowers/specs/2026-12-13-sky-redesign-foundation-design.md`

## Global Constraints

- The sky uses the browser's clock and UTC instants from the server; the server's clock never picks the phase.
- Phases: `night`, `dawn`, `morning`, `day`, `evening`. Weather groups: `clear`, `cloudy`, `rain`, `snow`, `fog`, `storm`.
- Phase boundaries: dawn = sunrise ± 20 min; morning = dawn end to sunrise + (sunset − sunrise) / 3; day = to sunset − 20 min; evening = sunset ± 20 min; night otherwise. Polar day (daylight 24 h) is `day` all day; polar night (daylight 0) is `night`.
- WMO weather code groups: 0, 1 clear; 2, 3 cloudy; 45, 48 fog; 51 to 67 and 80 to 82 rain; 71 to 77, 85, 86 snow; 95 to 99 storm; anything else clear.
- No city or no forecast: sunrise 07:00 and sunset 19:00 in device local time, weather `clear`.
- Night = dark tokens (`.dark` on `<html>`). Theme setting values: `sky` (default), `day`, `night`, stored in `localStorage["theme"]`; old values migrate `dark` → `night`, `light` → `sky`.
- Sky checked on load and every 10 minutes; the endpoint is fetched at most once per device-local date. A change crossfades over 3 s, instantly with `prefers-reduced-motion`.
- Glass falls back to a solid fill when `backdrop-filter` is unsupported or `prefers-reduced-transparency: reduce`.
- Contrast: every `contrastPairs` entry whose `bg` is `canvas`, `card` or `sheet` must meet its `min` on the composite of glass (and of the sheet) over every phase × weather field and over that phase's glow.
- One typeface: Onest (400, 500, 600, 700) for `sans`, `display` and `editorial`; JetBrains Mono stays for `mono`. Instrument Serif and Inter are removed.
- Menu places and routes: Today `/today`, Practice `/practice`, Read `/read`, Ask `/ask`, You `/you`. Old URLs keep working; `/` and `/dashboard` lead to `/today`.
- Landing: general and exam modes `/today`; agentic mode `/assistant` (inside Ask).
- Nothing new is sent to Open-Meteo (still only coordinates and a date). Tests never call the real forecast service.
- English and French strings for every new line, identical keys; new French strings use "tu". No emoji, no em-dash (U+2014; tests build it with `chr(0x2014)` / `String.fromCodePoint(0x2014)`), no ruled or grid backgrounds.
- Every page reads clearly and works at 320 px, by day and at night; keyboard focus visible on glass; the menu is a `<nav>` with `aria-current` on the current place.
- Lighthouse CI and the Playwright snapshot job keep passing (update snapshots deliberately, never to hide a regression).

## Review Focus

- The night glow behind a panel lowers contrast where the moon sits: the contrast test also checks text on glass over each phase's glow (Task 2).
- A learner whose device is in another time zone than their saved city (travelling) gets the sky of where the sun actually is for that city's sun times, compared as UTC instants (Task 3 test `test_travel_uses_instants`).
- A browser without `backdrop-filter`, or "reduce transparency" on: text never sits on raw sky (Task 5 test on the generated CSS).
- The sky endpoint is slow or fails: the page draws a time-only sky at once and never waits or errors (Task 4 test).
- A learner of English opens `/` or `/today`: they see the Today panels, not an error or a redirect loop (Task 7 test); an old bookmark to `/dashboard` lands on Today (Task 8 test).

---

### Task 1: Sun times and hourly weather for the sky

**Files:**
- Modify: `backend/services/weather/forecast.py`
- Create: `backend/apps/core/sky.py`
- Modify: `backend/apps/core/views.py`, `backend/apps/core/urls.py`
- Test: `backend/services/weather/tests/test_forecast.py` (extend the existing forecast tests wherever they live), `backend/apps/core/tests/test_sky_api.py`

**Interfaces:**
- Produces: `GET /api/core/sky/` (name `core-sky`, any signed-in user) returning either `{"available": false}` or `{"available": true, "sunrise": "<ISO UTC>"|null, "sunset": "<ISO UTC>"|null, "polar": null|"day"|"night", "hourly": [{"at": "<ISO UTC>", "code": int}, ... 24 items]}`. ISO UTC strings end in `Z`.
- `fetch_forecast(lat, lon, day)` keeps `{"code", "high", "low"}` and adds `"sunrise"`, `"sunset"` (local ISO strings as Open-Meteo returns them, or None), `"daylight"` (seconds, or None), `"utc_offset"` (seconds) and `"hourly"` (list of `(local ISO, code)` or `[]`).

- [ ] **Step 1: Write the failing tests**

```python
def test_forecast_adds_sun_and_hourly(fake_open_meteo):  # response with daily sunrise/sunset/daylight_duration, hourly weather_code, utc_offset_seconds
    f = fetch_forecast(43.65, -79.38, date(2026, 12, 13))
    assert f["code"] == 71 and f["sunrise"] == "2026-12-13T07:42" and len(f["hourly"]) == 24

def test_forecast_without_extras_keeps_the_basics(fake_open_meteo_old_shape):
    f = fetch_forecast(43.65, -79.38, date(2026, 12, 13))
    assert f["high"] is not None and f["sunrise"] is None and f["hourly"] == []

def test_forecast_params_send_only_coordinates_and_date(captured_request):
    assert set(captured_request.params) == {"latitude", "longitude", "daily", "hourly", "timezone", "start_date", "end_date"}

def test_sky_no_city(client_with_user_without_city):
    assert client.get(reverse("core-sky")).json() == {"available": False}

def test_sky_with_city_returns_utc_instants(client_with_toronto_user, patched_forecast):
    body = client.get(reverse("core-sky")).json()
    assert body["sunrise"] == "2026-12-13T12:42:00Z" and body["hourly"][0]["at"].endswith("Z") and body["polar"] is None

def test_sky_polar_night(patched_forecast_daylight_zero):
    assert body["polar"] == "night" and body["sunrise"] is None

def test_sky_forecast_failure(patched_forecast_none):
    assert body == {"available": False}

def test_sky_uses_the_learners_local_date(patched_forecast, user_in_tokyo, frozen_utc_time):
    # 2026-12-13T20:00Z is 14 December in Tokyo
    assert patched_forecast.call_args.args[2] == date(2026, 12, 14)

def test_sky_requires_login(anon_client):
    assert anon_client.get(reverse("core-sky")).status_code == 401
```

- [ ] **Step 2: Run them and see them fail** (`cd backend && GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test <venv python> -m pytest apps/core/tests/test_sky_api.py services/weather -q -p no:cacheprovider`).
- [ ] **Step 3: Implement.** In the same single Open-Meteo call add `daily=...,sunrise,sunset,daylight_duration` and `hourly=weather_code`; read `utc_offset_seconds`. Missing extras give None / `[]`, never a failure. Bump the cache key prefix to `weather2:` so old cached entries without extras are not used. `apps/core/sky.py`: `sky_for(user, now=None) -> dict` using the learner's local date (`local_now(user, now).date()` from `apps.core.sessions.builder`), converting local ISO + offset to UTC `Z` strings; `polar` from `daylight` (>= 86340 s day, <= 60 s night). `SkyView(APIView)` with `IsAuthenticated`, works for every target language.
- [ ] **Step 4: Run the backend suite and ruff; all pass.**
- [ ] **Step 5: Commit** `feat(core): sun times and hourly weather for the sky`

### Task 2: Tokens for sky, glass, shape and type

**Files:**
- Modify: `frontend/src/design/tokens.json`, `frontend/scripts/tokens/build.mjs`, `frontend/scripts/tokens/contrast.mjs`, `frontend/scripts/tokens/build.test.mjs`, `frontend/scripts/tokens/contrast.test.mjs`
- Regenerate: `frontend/src/design/tokens.css`, `frontend/design/paper.tokens.json`
- Modify: `frontend/index.html` (font link), `frontend/src/index.css` (the hard-coded Instrument Serif rule near line 697)

**Interfaces:**
- Produces in `tokens.json` a `sky` block:
  - `sky.phases.<phase> = {"field", "glow", "ground", "mode": "light"|"dark"}` for the five phases. Starting values from the prototypes: dawn `#E9C9B4 / #F7E2A6 / #F3E3D8` light; morning `#C9D6E2 / #F7E7BE / #EEF2F5` light; day `#9FB5C9 / #F5D9A2 / #E9EEF2` light; evening `#D9B7B9 / #F2C9A0 / #EADDE0` light; night `#1C2440 / #C9D3F0 / #263055` dark.
  - `sky.weather.<group> = {"mix": hex, "amount": 0..1}` for cloudy, rain, snow, fog, storm (clear has none). Start: cloudy `#AAB4BD` 0.35, rain `#8E979F` 0.55, snow `#D9DEE3` 0.45, fog `#C9CDD0` 0.6, storm `#5E6670` 0.6.
  - `sky.glass.light|dark = {"fill", "alpha", "edge", "blur"}` (start light `#FFFFFF` 0.52, dark `#141A30` 0.56, blur `22px`); `sky.sheet.light|dark = {"fill", "alpha"}` (start `#FFFFFF` 0.88, `#12162A` 0.88).
- Produces in `tokens.css`: for each phase and each weather, a selector `:root[data-sky-phase="<p>"][data-sky-weather="<w>"]` setting `--sky-field`, `--sky-glow`, `--sky-ground`; and `:root` / `.dark` blocks setting `--glass-fill`, `--glass-edge`, `--glass-blur`, `--sheet-fill` (rgba strings). `mixHex(a, b, amount)` exported from `build.mjs`.
- Radii: `sm` 12px, `md` 16px, `lg` 22px, add `panel` 28px (usage: page panels), `full` stays.
- Fonts: `sans`, `display`, `editorial` = `'Onest', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; type entries that used weight 400 at display sizes (`display`, `display-xl`, `h1`, `h2`) get weight 600 and letterSpacing `-0.02em`.

- [ ] **Step 1: Write the failing tests** (node:test, in the two existing test files)

```js
test('every phase x weather has field, glow and ground in the CSS', () => { /* 5 x 6 selectors, each with the 3 vars */ });
test('mixHex mixes linearly', () => assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080'));
test('text on glass passes over every sky', () => {
  // for each phase, weather, and for the phase glow: composite(glass[mode] over mixed field) ;
  // every contrastPairs entry with bg canvas|card|sheet uses that composite as bg and semantic[fg][mode] as fg; ratio >= min
});
test('text on the sheet passes over every sky', () => { /* same with sky.sheet */ });
test('fonts are Onest and mono only', () => { /* no 'Instrument Serif' or 'Inter' in tokens.css, index.html, index.css */ });
```

- [ ] **Step 2: Run `npm run test:unit` and see them fail.**
- [ ] **Step 3: Implement** the token block, the generator output and `composite(fgHex, alpha, bgHex)` in `contrast.mjs`; adjust starting colours (not the rule) until every combination passes; regenerate with `node scripts/tokens/build.mjs` and check with `--check`. Swap the Google Fonts link to `family=Onest:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600`.
- [ ] **Step 4: `npm run test:unit`, `npm test`, `npm run build` pass.**
- [ ] **Step 5: Commit** `feat(design): sky, glass, shape and type tokens`

### Task 3: The sky engine

**Files:**
- Create: `frontend/src/lib/sky.js`, `frontend/src/lib/sky.test.js` (node:test, runs in `npm run test:unit`)

**Interfaces:**
- Produces:
  - `weatherGroup(code: number|null) -> "clear"|"cloudy"|"rain"|"snow"|"fog"|"storm"`
  - `phaseAt(nowMs: number, sunriseMs: number, sunsetMs: number) -> phase`
  - `skyFor({ nowMs, sky }) -> { phase, weather, dark }` where `sky` is the `/api/core/sky/` body or null. Uses the fallback times (07:00 / 19:00 device local on the date of `nowMs`) when `sky` is null, unavailable, or has no sun times and no polar flag. Weather = the hourly entry whose `at` is the latest at or before `nowMs` (else the first; else `clear`). `dark` = `phase === "night"`.
  - `greetingKey(nowMs, phase, started: boolean) -> "today.greeting.morning"|"today.greeting.back"|"today.greeting.afternoon"|"today.greeting.evening"`: device-local hour < 12 gives morning (or back when started); else evening when phase is evening or night; else afternoon.

- [ ] **Step 1: Write the failing tests**

```js
test('Toronto in December: night at 17:30 local', ...);           // sunrise 12:42Z, sunset 21:44Z, now 22:30Z -> night
test('Paris in June: day at 21:00 local', ...);                    // sunset 19:58Z, now 19:00Z -> day
test('dawn and evening are 20 minutes around the sun', ...);       // sunrise-19min dawn, sunrise-21min night; sunset+19 evening
test('morning ends a third into daylight', ...);
test('polar day and polar night', ...);                            // { polar: 'day' } -> day at any hour; 'night' -> night
test('no city falls back to 07:00 and 19:00 local, clear', ...);
test('weather follows the current hour', ...);                     // hourly codes 0 then 61 at 14:00Z; now 14:30Z -> rain
test('weather groups', ...);                                       // 0,1 clear; 3 cloudy; 45 fog; 65 rain; 81 rain; 73 snow; 86 snow; 96 storm; 999 clear; null clear
test('test_travel_uses_instants', ...);                            // same sky body, process TZ changed (set process.env.TZ before import in a child test file or pass offset) gives the same phase
test('greetings', ...);                                            // 09:00 not started morning, started back; 15:00 day afternoon; 15:00 evening phase evening
```

- [ ] **Step 2: Run `npm run test:unit` and see them fail.**
- [ ] **Step 3: Implement** as pure functions (no DOM, no React).
- [ ] **Step 4: Tests pass.**
- [ ] **Step 5: Commit** `feat(sky): the sky engine`

### Task 4: The sky on the page and the theme setting

**Files:**
- Create: `frontend/src/contexts/SkyContext.jsx`, `frontend/src/components/sky/SkyBackdrop.jsx`, tests in `frontend/src/contexts/__tests__/SkyContext.test.jsx`, `frontend/src/components/sky/__tests__/SkyBackdrop.test.jsx`
- Modify: `frontend/src/api/core.js` (`getSky()` = `GET /core/sky/`), `frontend/src/main.jsx` or `App.jsx` (provider swap), `frontend/src/pages/Settings.jsx` (theme control), every importer of `useTheme` (grep), locales
- Delete: `frontend/src/contexts/ThemeContext.jsx` once nothing imports it

**Interfaces:**
- Consumes: `skyFor`, `greetingKey` (Task 3); `--sky-*` vars (Task 2).
- Produces: `SkyProvider`, `useSky() -> { phase, weather, dark, theme, setTheme(theme: "sky"|"day"|"night") }`. Sets on `document.documentElement`: `data-sky-phase`, `data-sky-weather`, and `.dark` iff dark. Theme `day` forces phase `day` (weather still live), `night` forces `night`.
- `SkyBackdrop`: fixed full-viewport layer behind the app (`aria-hidden`), drawing `--sky-field`, one blurred glow, the ground band, and 6 small stars only at night; crossfade 3 s via opacity on a second layer, no animation loop.
- Settings: a radio group "Sky" with options `settings.sky.follow` ("Follow my sky" / "Suivre mon ciel"), `settings.sky.day` ("Always day" / "Toujours le jour"), `settings.sky.night` ("Always night" / "Toujours la nuit"). When the learner has no city, the group shows `settings.sky.addCity` ("Add your city so the sky follows your weather." / "Ajoute ta ville pour que le ciel suive ta météo.") next to the existing city field.

- [ ] **Step 1: Write the failing tests**

```js
it('draws a time-only sky before the endpoint answers', ...);      // getSky pending -> data-sky-phase set at once
it('refines with the endpoint', ...);                               // resolves with rain -> data-sky-weather="rain"
it('keeps the time-only sky when the endpoint fails', ...);         // rejects -> no error UI, phase set
it('night adds .dark and day removes it', ...);
it('theme night forces night; theme day forces day', ...);
it('migrates old theme values', ...);                               // localStorage theme "dark" -> "night", "light" -> "sky"
it('re-checks every 10 minutes and fetches once per local date', ...);  // fake timers
it('the backdrop shows stars only at night and is aria-hidden', ...);
it('Settings changes the theme', ...);
it('Settings suggests a city when none is set', ...);
```

- [ ] **Step 2: Run `npm test` and see them fail.**
- [ ] **Step 3: Implement.** Keep the fetched body in memory keyed by device-local date.
- [ ] **Step 4: `npm test`, `npm run lint`, `npm run build` pass.**
- [ ] **Step 5: Commit** `feat(sky): the sky behind the app and the theme setting`

### Task 5: Glass kit

**Files:**
- Modify: `frontend/src/index.css` (glass utilities), kit components in `frontend/src/components/ui/` (Card, Button, IconButton, Dialog, Drawer, Input, Field, Badge, FilterChips, PageHeader, EmptyState, FeedbackPanel, ProgressBar, Checkbox, Label; and neutral treatment for NotebookCover, Postcard, Cover, Reading), their tests

**Interfaces:**
- Produces utilities: `glass` (panel: `--glass-fill`, `backdrop-filter: blur(var(--glass-blur)) saturate(160%)`, 1px `--glass-edge`, inset top highlight, soft shadow, `rounded-panel` or `rounded-lg` by role), `glass-sheet` (`--sheet-fill`, same blur), `glass-control` (fully rounded, lighter fill). Fallback: `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` and `@media (prefers-reduced-transparency: reduce)` set the fill to `var(--pp-card)` at full opacity and drop the blur.
- Radii by role: page panels `rounded-panel`, inner cards `rounded-lg`, inputs `rounded-md`, buttons and chips `rounded-full`.

- [ ] **Step 1: Write the failing tests**

```js
it('Card renders as glass', ...);                 // has class glass
it('Button is fully rounded', ...);
it('the CSS has the solid fallbacks', ...);      // read src/index.css as text: contains the @supports not rule and prefers-reduced-transparency rule, both setting the fill without blur
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement;** keep every component's props and behaviour; only classes change.
- [ ] **Step 4: `npm test`, `npm run test:unit`, lint, build pass.**
- [ ] **Step 5: Commit** `feat(design): glass kit`

### Task 6: The app shell: glass menu, hubs, dictionary search, glass sheet

**Files:**
- Modify: `frontend/src/components/Layout.jsx` (rewrite the shell; it is 576 lines, split into `components/shell/GlassMenu.jsx`, `components/shell/DictionarySearch.jsx`, `components/shell/places.js`), `frontend/src/lib/modeConfig.js`, `frontend/src/components/ModeLanding.jsx`, `frontend/src/App.jsx`, locales
- Create: `frontend/src/pages/hubs/PracticeHub.jsx`, `ReadHub.jsx`, `AskHub.jsx`, `YouHub.jsx`, `frontend/src/components/shell/HubTile.jsx`, tests in `frontend/src/components/shell/__tests__/` and `frontend/src/pages/hubs/__tests__/`
- Modify: `frontend/src/components/__tests__/Layout.test.jsx`, `frontend/src/__tests__/App.routes.test.jsx`

**Interfaces:**
- Produces `places.js`:
  - `PLACES = [{ key: "today", to: "/today" }, { key: "practice", to: "/practice" }, { key: "read", to: "/read" }, { key: "ask", to: "/ask" }, { key: "you", to: "/you" }]`
  - `placeFor(pathname) -> key`: `/`, `/today*`, `/dashboard` today; `/practice*`, `/mini-games*`, `/grammar*`, `/exam-prep*` practice; `/read`, `/news*`, `/discover`, `/topics*`, `/lesson*`, `/our-notes*`, `/documents` read; `/ask`, `/assistant*`, `/agents*` ask; `/you`, `/progress*`, `/report`, `/my-notes*`, `/settings` you; `/dictionary*` none.
  - `HUB_ITEMS = { practice: [...], read: [...], ask: [...], you: [...] }` with `{ to, labelKey, lineKey, icon, languages?, tcf? }`, reusing the existing nav icons and the language and tcf filters from `filterNavForMode`. Practice: exam-prep, dictation, pronunciation, conjugation, flashcards (`/practice/srs`), mini games, grammar; exam mode puts exam-prep first, other modes last. Read: news, discover, topics, our notes (en only). Ask: assistant, agents. You: progress, report (fr, tcf), mistakes (`/progress/mistakes`), my notes, settings, log out (button).
  - `REDESIGNED = ["/today", "/practice", "/read", "/ask", "/you"]` (exact paths): every other route renders inside `<div class="glass-sheet rounded-panel">`.
- `GlassMenu`: `<nav aria-label>` floating bottom centre, five links with drawn icons and labels, current place `aria-current="page"` and a lighter pill; on screens under 400 px icons with short labels; leaves space so content is never hidden behind it (bottom padding on the main area).
- `DictionarySearch`: a glass icon button top right on every page; opens a dialog with a search field calling the existing dictionary API and showing results; "Open the dictionary" link to `/dictionary`.
- `modeConfig`: landing `/today` for general and exam, `/assistant` for agentic; `visible` lists no longer filter the menu (keep the export for hub language filters only if still needed, else remove).
- Copy (en / fr): places `Today / Aujourd'hui`, `Practice / S'entraîner`, `Read / Lire`, `Ask / Demander`, `You / Toi`; one-line descriptions per hub tile; `Search the dictionary / Chercher dans le dictionnaire`.

- [ ] **Step 1: Write the failing tests**

```js
it('the menu has five places in order', ...);
it('marks the current place for deep pages', ...);    // /practice/dictation -> Practice aria-current; /news/3 -> Read; /settings -> You
it('placeFor covers every route in App.jsx', ...);     // iterate App routes except /login, /register, /dictionary, * ; each maps to a place
it('hubs filter by language and tcf', ...);            // English learner: no Report in You, Our notes in Read; French: Report present if tcf
it('exam mode leads Practice with exam practice', ...);
it('non-redesigned pages sit on the glass sheet', ...); // /settings inside .glass-sheet; /today not
it('dictionary search opens and links to the full page', ...);
it('landing: general and exam to /today, agentic to /assistant', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement;** the user menu items (account, log out, mode switch) move into the You hub and Settings; nothing that was reachable becomes unreachable.
- [ ] **Step 4: `npm test`, lint, build pass.**
- [ ] **Step 5: Commit** `feat(shell): the glass menu, hubs and dictionary search`

### Task 7: Today, the home page

**Files:**
- Modify: `frontend/src/pages/Today.jsx` (and split new pieces into `frontend/src/components/today/`: `TodayGreeting.jsx`, `PlanPanel.jsx`, `HomePanels.jsx`), locales, Today tests

**Interfaces:**
- Consumes: `useSky()`, `greetingKey` (Tasks 3, 4); `getStats` (`api/gamification`), `getSRSDueCards` (`api/progress`), `getRandomVocabulary` (`api/content`), `AudioPlayButton`.
- Produces:
  - `TodayGreeting`: `t(greetingKey(...), { name })` where name is the user's first name, else no name. Copy: `today.greeting.morning` "Good morning, {{name}}" / "Bonjour {{name}}"; `.back` "Welcome back" / "Bon retour"; `.afternoon` "Good afternoon" / "Bon après-midi"; `.evening` "Good evening" / "Bonsoir" (each with and without a name). The line under it: not started `today.line.start` "{{minutes}} minutes this morning." / "{{minutes}} minutes ce matin."; questions left `today.line.questions` (plural forms) "{{count}} questions left, then writing." / "Encore {{count}} questions, puis l'écriture."; only writing or speaking left `today.line.practice` "Writing and speaking left." / "Il reste l'écriture et l'oral."; done `today.line.done` "Your morning is done. Something extra?" / "Ta matinée est faite. Un petit extra ?".
  - Weather top right as today.
  - `PlanPanel`: read, questions (n of 8), write, speak, each with time or progress, as one glass panel; then the article, questions, examples, Write and Speak, "how this was made", each a glass panel. Behaviour unchanged.
  - Done state: score and rating as today, plus links `today.extra.weakest` "Practise your weakest points" / "Travaille tes points faibles" (to `/today/review`) and `today.extra.read` "Read another article" / "Lis un autre article" (to `/news`).
  - `HomePanels` (for everyone, below the plan for French learners, alone for learners of English): streak (from `getStats`), flashcards due (count, link `/practice/srs`), word of the day (with audio). Each panel hides itself when its call fails.
  - Learners of English: Today no longer redirects; it shows the greeting (line `today.line.english` "Here is your day." / "Voici ta journée.") and `HomePanels`, and never calls `/api/core/today/`.
- 320 px: one column.

- [ ] **Step 1: Write the failing tests**

```js
it('greets by time and progress', ...);              // 09:00 not started "Bonjour Camille"-style key; started -> back; 15:00 afternoon; night -> evening
it('the line follows the session', ...);             // not started minutes; 3 of 8 -> 5 questions left; 8 of 8 practice pending -> practice line; all done -> done line
it('done shows the two extra links', ...);
it('English learner sees panels and no session call', ...);   // getToday not called; no redirect
it('home panels hide on failure', ...);
it('the session behaves as before', ...);            // existing Today tests keep passing (answering, follow-ups, write/speak)
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: `npm test`, lint, build pass.**
- [ ] **Step 5: Commit** `feat(today): today on the sky, home for everyone`

### Task 8: Retire the Dashboard; stats move to You

**Files:**
- Modify: `frontend/src/pages/Progress.jsx` (add the Dashboard's stats header, skills dial, recent activity and exam countdown), `frontend/src/App.jsx` (`/` and `/dashboard` → `<Navigate to="/today" replace />`), `frontend/src/components/ModeLanding.jsx` (or remove it if the index route becomes the redirect), tests
- Move: `CompassDial`, `HybridHeader`, `RecentActivity`, `ExamCountdown` from `pages/Dashboard.jsx` into `frontend/src/components/progress/`
- Delete: `frontend/src/pages/Dashboard.jsx`, `frontend/src/components/core/TodayWidget.jsx` if nothing else uses it, and their tests; the quote card and Dashboard-only helpers

**Interfaces:**
- Consumes: `getStats`, `getTrendReport` (`api/gamification`).
- Produces: Progress shows stats, skills dial, recent activity, exam countdown (when an exam date is set) above its existing content.

- [ ] **Step 1: Write the failing tests**

```js
it('/dashboard and / lead to Today', ...);           // MemoryRouter at /dashboard renders Today
it('Progress shows the stats and the skills dial', ...);
it('exam countdown shows only with an exam date', ...);
it('no route imports Dashboard', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: `npm test`, `npm run test:unit`, lint, build pass; update Playwright snapshots only for screens that changed on purpose.**
- [ ] **Step 5: Commit** `feat(progress): the dashboard's stats move to You`

### Task 9: The UI kit

**Files:**
- Create: `frontend/kit.html`, `frontend/src/kit/main.jsx`, `frontend/src/kit/KitBoard.jsx`, `frontend/src/kit/ControlBar.jsx`, `frontend/src/kit/Frame.jsx`, `frontend/src/kit/fakeClient.js`, `frontend/src/kit/fixtures/` (made-up data per endpoint), `frontend/vite.kit.config.mjs`, tests in `frontend/src/kit/__tests__/`
- Modify: `frontend/package.json` (scripts `kit`, `kit:build`), `frontend/scripts/checks/no-gallery-in-build.mjs` (marker `data-ui-kit`), `.gitignore` (`frontend/dist-kit/`)
- Delete: `frontend/src/pages/dev/UiGallery.jsx` and its `/dev/ui` route in `App.jsx`

**Interfaces:**
- Consumes: every kit component (Task 5), `SkyProvider` (Task 4), the shell pieces and hubs (Task 6), Today (Task 7).
- `vite.kit.config.mjs`: root `frontend`, input `kit.html`, `outDir` `dist-kit`, and an alias that resolves the app's API client module (`src/api/client.js`) to `src/kit/fakeClient.js` for the kit only.
- `fakeClient.js`: the same interface as the real client (`get`, `post`, `patch`, `put`, `delete`, `interceptors` as no-ops) returning `{ data }` from `fixtures/` by method and URL pattern, with a short delay; an unknown URL resolves `{ data: {} }` and logs nothing.
- `KitBoard`: the root carries `data-ui-kit`. Sections: Tokens (each phase x weather as a swatch strip, the colour roles, the type scale in Onest, the radii), Components (each kit component in default, hover-like, focus, disabled, loading and error states where it has them), Screens (frames for `/today` as a French learner mid-session, `/today` as a learner of English, `/practice`, `/read`, `/ask`, `/you`, `/settings`, `/progress`), each frame at 390 px and 1280 px wide side by side, rendering the real page inside a `MemoryRouter` and the real shell.
- `ControlBar`: phase (five) and weather (six) pickers, theme (`sky`/`day`/`night`), language (en/fr); it sets the same `data-sky-*` attributes and `.dark` the provider sets, and the i18n language.
- Fixtures use made-up people only (for example "Camille").

- [ ] **Step 1: Write the failing tests**

```js
it('the board renders tokens, components and screens', ...);   // three section headings; at least one frame per listed route
it('screens render with the fake client and no network', ...); // fetch/axios real client never called; Today frame shows the fixture article title
it('the control bar changes the sky and language', ...);       // pick night + snow -> html has data-sky-phase="night", data-sky-weather="snow", .dark; pick fr -> a French string appears
it('unknown URLs resolve empty', ...);
it('the production build has no kit', ...);                    // check script finds no data-ui-kit marker (run after build in CI as today)
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement;** `npm run kit` serves it on the dev server; `npm run kit:build` writes `frontend/dist-kit/`, whose `kit.html` opens from a static server.
- [ ] **Step 4: `npm test`, `npm run build && npm run check:build`, `npm run kit:build`, lint pass.**
- [ ] **Step 5: Commit** `feat(kit): the UI kit board`

### Task 10: Docs and the owner preview

**Files:**
- Modify: the design-system docs (find where the Cahier look is documented: `grep -rl "Cahier" docs`), `docs/wiki` pages that describe the navigation or Today, `docs/specs/core.md` (Today as home)

- [ ] **Step 1:** Document, as built: the sky (inputs, phases, weather groups, fallback, theme setting), glass and its fallback, radii by role, Onest, the five places and hubs, the dictionary search, the glass sheet rule for pages not yet redesigned, Today as home, the Dashboard's retirement, `GET /api/core/sky/`, and the UI kit (how to open and build it).
- [ ] **Step 2:** Preview on :8001 / :5174 against a migrated copy of the dev database with made-up learners (French and English) and a faked sky response for each phase and for rain and snow; screenshots of Today, a hub and one non-redesigned page (Settings) at 320 px and desktop, every phase, English and French.
- [ ] **Step 3:** Commit `docs: the sky redesign foundation`

### Task 11: Today's rail (added after the owner preview)

**Files:**
- Modify: `frontend/src/pages/Today.jsx`, `frontend/src/components/today/PlanPanel.jsx`, `frontend/src/components/today/HomePanels.jsx`
- Create: `frontend/src/components/today/TodayRail.jsx`, `frontend/src/components/today/FocusPanel.jsx`, `frontend/src/components/today/ExamPanel.jsx`, tests in `frontend/src/components/today/__tests__/`
- Modify: kit fixtures in `frontend/src/kit/fixtures/` if a widget needs data the fixtures lack; locales; the Today section of `docs/specs/design-system.md` and the Today wiki text

**Interfaces:**
- Consumes: the Today payload (`targets: [{key, label_fr, label_en, kind}]`, `returning_mistakes`, `items`, `practice`, `minutes`), `user.tcf_exam_date`, the home panel calls from Task 7.
- `TodayRail`: an `<aside aria-label>` holding, in order: `PlanPanel` (with a progress bar: answered steps over all steps, and the current step marked with `aria-current="step"`), `FocusPanel` (target chips with French labels; the line `today.focus.back` "{{count}} old mistake came back." / "{{count}} old mistakes came back." with fr "{{count}} ancienne erreur est revenue." / "{{count}} anciennes erreurs sont revenues." when `returning_mistakes > 0`), streak and flashcards side by side, `ExamPanel` (days to `tcf_exam_date`, hidden when unset or past), word of the day. Title copy: `today.focus.title` "Practising today" / "Au programme aujourd'hui"; `today.exam.title` "TCF exam" / "Examen TCF"; `today.exam.days` plurals "{{count}} day" / "{{count}} days", fr "{{count}} jour" / "{{count}} jours".
- Layout: from `lg`, a two-column grid `minmax(300px, 340px) 1fr` with the rail `position: sticky; top: <header height + gap>` and `align-self: start`; when the rail is taller than the viewport minus header and menu clearance, it is not sticky (measure with a ResizeObserver or use `max-height` with the page's own scroll; the plan picks: not sticky when taller). Below `lg`, one column: rail first, then the session. Learners of English: the widgets in a responsive grid, no rail.

- [ ] **Step 1: Write the failing tests**

```js
it('the rail holds plan, focus, streak and cards, exam, word in order', ...);
it('the plan marks the current step and shows progress', ...);   // 3 of 8 answered -> progressbar value; questions row aria-current="step"
it('focus shows target chips and the came-back line only when > 0', ...);
it('exam panel shows days and hides without a date or when past', ...);
it('the rail is sticky on wide screens only when it fits', ...);  // class/style toggled by the measured height
it('English learners get the widget grid, no rail', ...);
it('everything the session did before still works', ...);       // existing Today tests pass
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement;** check in a browser at 320, 768 and 1280 px, day and night, en and fr.
- [ ] **Step 4: `npm test`, lint, build, `kit:build` pass.**
- [ ] **Step 5: Commit** `feat(today): a rail that follows you`

