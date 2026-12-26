# Frontend Architecture

> The Lingaru web client is a React 19 single-page app served as static files by nginx. It talks only to the Django REST API under `/api/`. This page covers how the app boots, how routes map to pages and API calls, how the session works, where state lives, and how to add a page.

**Code:** `frontend/src/` · **Spec:** [specs/frontend.md](../specs/frontend.md) · **Related:** [Frontend Design System](Frontend-Design-System.md), [Internationalization](Internationalization.md), [Mini Games](Mini-Games.md)

## Overview

```mermaid
flowchart LR
  B[Browser] -->|GET /| N[nginx]
  N -->|index.html + /assets/*| B
  B -->|XHR /api/*| N -->|proxy| D[Django / DRF]
  subgraph SPA [frontend/src]
    M[main.jsx] --> A[App.jsx: providers + Routes]
    A --> L[Layout: sky + glass menu + Outlet]
    L --> P[pages/*.jsx]
    P --> API[api/*.js] --> C[api/client.js: Axios]
  end
```

| Layer | Tech |
|---|---|
| UI | React 19, function components and hooks only |
| Routing | React Router 7 (`BrowserRouter`, nested `<Routes>`) |
| HTTP | Axios 1.x, one shared instance |
| Styling | Tailwind CSS 4 + `@tailwindcss/typography`, plus custom classes in `index.css` |
| i18n | i18next + react-i18next + browser language detector |
| Markdown | react-markdown 10 + remark-gfm |
| Errors | `@sentry/react`; a no-op when `VITE_SENTRY_DSN` is empty at build time. `dataCollection` sends no query strings and no user details (`src/sentry.test.jsx` checks it) |
| Build | Vite 8 |
| Lint / tests | ESLint 9 flat config; Vitest and `node:test`; Playwright smoke tests and visual snapshots; Lighthouse CI |

## Key concepts

| Term | Meaning |
|---|---|
| **Mode** | `user.mode` is one of `general`, `exam` or `agentic`. It picks the landing route and what leads each hub; it hides nothing and changes no colours. Mirrored to `<html data-mode>`. |
| **Target language** | `user.target_language` (`fr` or `en`): the language being learned. Content queries are scoped by it on the server. |
| **UI language** | `user.ui_language` (`en` or `fr`): the language of the app chrome. See [Internationalization](Internationalization.md). |
| **Blocks** | Structured payloads attached to assistant replies (`audio`, `vocab_card`, `quiz`, `feature_widget`, ...), rendered by `components/blocks/MessageBlocks.jsx`. |
| **Inline widget** | A one-round mini version of a feature, rendered inside chat by `FeatureWidgetBlock.jsx`. |
| **Feature availability** | `lib/featureAvailability.js`: a static table of which features exist per target language. Unavailable features are dimmed with `ComingSoonBadge`. |

## How it works

### Boot

1. `index.html` runs an inline script that sets the sky phase, the weather and the `dark` class (night, the dark themes and the painted ones by night) before React loads, from the cached sky body (`sky-body`, when a learner is signed in; of one from the last 14 days only the sun) or the clock, then the saved theme choice, so the first frame already has the right sky. It also loads the Onest and JetBrains Mono fonts from Google Fonts.
2. `main.jsx` calls `initSentry()`, imports `index.css` and `i18n.js`, and renders `<StrictMode><BrowserRouter><App/></BrowserRouter></StrictMode>`.
3. `App.jsx` nests the providers in this order:

```
ThemeProvider → AuthProvider → LanguageProvider → ModeProvider → ToastProvider → <Routes>
```

4. `AuthProvider` loads the current user with `GET /api/users/me/` when a session exists. `ProtectedRoute` shows a loading state until that resolves.

### Routing map

Every authenticated route is nested under `/` → `<ProtectedRoute><Layout/></ProtectedRoute>`. All page modules are imported eagerly in `App.jsx`.

| Path | Page | API calls (module) |
|---|---|---|
| `/login` | `Login` | `POST /users/login/`, `GET /users/me/` (via `AuthContext`) |
| `/register` | `Register` | `POST /users/register/` (via `AuthContext`) |
| `/` (index) | `ModeLanding` | Redirects to `/today` (general and exam) or `/assistant` (agentic) |
| `/today` | `Today` | `getToday`, `answerToday`, `listFollowUps` (core), plus the home panels: `getStats` (gamification), `getFlashcardPlan` (progress), `getRandomWords` (content) |
| `/practice`, `/read`, `/ask`, `/you` | hub pages (`pages/hubs/`) | none; tiles built from `components/shell/places.js` |
| `/dashboard` | redirect | to `/today` (the Dashboard is retired; its stats are in Progress) |
| `/topics` | `Topics` | `getTopics` |
| `/topics/:id` | `TopicDetail` | `getTopic`, `getTopicProgress` |
| `/lesson/:id` | `LessonDetail` (+ `VideoSection`) | `getLesson`, `submitLessonVideo` |
| `/practice/quiz/random` | `RandomQuiz` | `GET /practice/quiz/random-lesson/`, then redirects to the quiz |
| `/practice/quiz/:lessonId` | `Quiz` | `startQuiz`, `submitAnswer`, `completeQuiz`, `completeLesson`, `generateTTS` |
| `/practice/dictation` | `Dictation` | `startDictation`, `checkDictation` |
| `/practice/pronunciation` | `Pronunciation` | `GET /content/vocabulary/random/`, `checkPronunciation`, `generateTTS` |
| `/practice/srs` | `SRSReview` | `getFlashcards`; `submitSRSReview` and `undoSRSReview` through `useFlashcardOutbox` |
| `/practice/conjugation` | `ConjugationDrill` | `getConjugationVerbs`, `checkConjugation` |
| `/progress` | `Progress` | `getStats`, `getBadges`, `getLeaderboard`, `getXPHistory` |
| `/progress/mistakes` | `MistakeJournal` | `getMistakes`, `markMistakesReviewed` |
| `/assistant` | `Assistant` | `sendChatMessage`, `getConversations`, `getConversation`, `sendImageQuery`, `sendVoiceChat`, `memory.*` |
| `/agents` | `Agents` | `getAgents` |
| `/agents/:slug` | `AgentRun` | `getAgent`, `startAgentRun`, `getAgentRuns`, `sendChatMessage(..., agentSlug)` |
| `/documents` | `Documents` | `getDocuments`, `uploadDocument`, `deleteDocument` |
| `/discover` | `Discover` (+ `DiscoverCard`) | `getFeed`, `generateMore`, `interactWithCard` |
| `/news`, `/news/:id` | `News`, `NewsArticle` | `getNews`, `generateNews`, `getNewsArticle`, `interactWithNews` |
| `/dictionary` | `Dictionary` | `lookupWord`, `conjugateVerb` |
| `/our-notes`, `/our-notes/:id` | `OurNotes`, `OurNotesDetail` | `listNotes`, `getNote`, `askNote`, `addNoteToSrs`, `generateNoteQuiz` |
| `/our-notes/review`, `/our-notes/review/:id` | `OurNotesReview` | `listNotes`, `getNote`, `generateNoteQuiz` |
| `/my-notes` | `MyNotes` | `listMyNotes` |
| `/my-notes/new`, `/my-notes/:id` | `MyNotesEdit` | `getMyNote`, `createMyNote`, `updateMyNote`, `deleteMyNote`, `runMyNoteAIAction` |
| `/my-notes/public/:id` | `MyNotesPublic` | `getPublicMyNote` |
| `/mini-games` + 6 games | `MiniGames`, `WordScramble`, ... | See [Mini Games](Mini-Games.md) |
| `/exam-prep` | `ExamPrepHub` | `getExamHub` |
| `/exam-prep/:section` | `ExamSection` | `getExamExercises`, `startExamSession` |
| `/exam-prep/:section/:sessionId` | `ExamExercise` | `submitExamResponse`, `pollExamGrading`, `completeExamSession`, `generateTTS` |
| `/grammar` | `GrammarHub` | `getGrammarHub` |
| `/grammar/library` | `GrammarLibrary` | `getGrammarTopics` |
| `/grammar/topics/:slug` | `GrammarTopic` | `getGrammarTopic`, `startGrammarSession` |
| `/grammar/drill/:sessionId` | `GrammarDrill` | `submitGrammarAnswer`, `completeGrammarSession` |
| `/settings`, `/settings/:section` | `Settings` | `PATCH /users/me/`, `PUT /users/change-password/`, `memory.*` |
| `*` | `NotFound` | none |

### Layout and navigation

- `components/Layout.jsx` renders the sky backdrop, the page and the floating glass menu (`components/shell/GlassMenu.jsx`), with five places: Today, Practice, Read, Ask and You. There is no sidebar. See [Frontend Design System](Frontend-Design-System.md#the-sky-look).
- A page declares its surface at its route with `<Surface>` (`components/shell/Surface.jsx`): plain for the page sheet, `sky` for the sky, `sky focus` for an exercise (header, menu and scroll fades step aside), `sky fill` for a chat (fills the scroll area). It replaces the old `REDESIGNED` and `onGlassSheet` path lists and the Layout's `fullHeight`. `focus` and `fill` reach the Layout through `ShellChromeProvider` in a layout effect, so nothing flashes. See [Page patterns](Frontend-Design-System.md#page-patterns).
- Settings has a section in the URL: `/settings` is the section list on a phone (the first section on a wide screen), and `/settings/:section` opens one.
- `Assistant.jsx` keeps the mode or scene and which drawer is open. In `pages/assistant/`: `useConversation.js` is the open chat and the list of chats, `useSending.js` what is sent in it (text, picture, recording) and what comes back when that fails, and `AssistantComposer.jsx` holds the draft, the "@" being typed, the picture and the microphone, so that writing never renders the messages (`__tests__/Assistant.renders.test.jsx` counts them). The hooks reach the draft only through the composer's `ref`.
- `Settings.jsx` only chooses the section; each is `pages/settings/<Name>Section.jsx`. Only the chosen section is mounted, so what must still be there after a visit to another section (typed passwords, an error, a save in flight) lives in that section's hook beside it (`useProfileForm`, `useLanguageSwitch`, `useInterfaceLanguage`, `usePrefsForm` for Learning and Games, `usePasswordForm`, `useMemoryForm` for the note being written and the filter, `useModeForm`, `useMenuPlace`), which `Settings.jsx` calls and hands to the section. The data download is `components/settings/useDataDownload.js`. Memory keeps only its list and the Undo of a removed note itself.
- The fields of Settings that wait for a Save button live in `components/settings/useAccountForm.js`, for all sections. When the user is read again (after any save), a field without an edit takes the new value and an edit stays. What saves at once (theme, menu, interface language) is not in it and always follows its own source.
- Settings, Appearance, has "Menu position": Bottom (the default), Top or Left. It is saved as `preferences.menu_position` and moves the menu at once. It applies from the `lg` breakpoint only; on a phone the menu stays at the bottom. `hooks/useMenuPosition.js` puts `data-menu` on `<html>`, and the room the menu takes follows it in `index.css`. Left is `components/shell/SideMenu.jsx`, with the pages of a place in a panel beside it (`components/shell/SidePanel.jsx`) and the state of both in `hooks/useSideMenu.js`: the panel belongs to the page it was opened on, so any other page closes it. "Clear glass" under it is `hooks/useMenuGlass.js`. See [Frontend Design System](Frontend-Design-System.md#the-sky-look).
- `components/shell/places.js` holds `PLACES`, `placeFor(pathname)` (which place a URL belongs to) and `HUB_ITEMS`; `hubItemsFor()` filters a hub by language and TCF target and orders it by mode. `lib/modeConfig.js` keeps the landing route per mode.
- A dictionary search button (`DictionarySearch`) sits at the top right of every page.
- One favicon (`/favicon.svg`) serves every mode.
- `/assistant` gets a full-bleed `<main>`; every other page is wrapped in a `max-w-7xl` container.
- `OnboardingModal` is shown while `user.mode` is `null`. On submit it PATCHes `mode`, `proficiency_level` and `target_language`, then calls `refreshUser()`.

### Session (auth) flow

```mermaid
sequenceDiagram
  participant U as User
  participant FE as SPA (AuthContext + api/client.js)
  participant API as /api/users/*
  U->>FE: submit login form
  FE->>API: POST /users/login/ {username, password}
  API-->>FE: {access, refresh}
  FE->>API: GET /users/me/
  API-->>FE: user profile
  Note over FE: Axios interceptor sends Authorization: Bearer access on every request
  FE->>API: any request returns 401
  FE->>API: POST /users/token/refresh/ {refresh}
  API-->>FE: {access, ...}
  FE->>API: retry original request once
  Note over FE: if refresh fails, session is cleared and the browser goes to /login
```

- Registration creates an inactive account that waits for admin approval. The client shows the pending message and does not log in.
- Logout clears the client session and navigates to `/login`.
- Session credentials are handled only by `contexts/AuthContext.jsx` and `api/client.js`. Other modules should go through the shared client.

### State

| Kind | Where it lives |
|---|---|
| Current user, login/logout | `AuthContext` (`useAuth()`) |
| Sky and theme (`sky`, `day`, `night`, seven of one colour and two painted ones, listed in `design/themes.js`) | `SkyContext` (`useSky()`), saved as `theme` and `scene-time` in localStorage |
| UI language | `LanguageContext` syncs `user.ui_language` into i18next and `<html lang>` |
| Mode | `ModeContext` mirrors `user.mode` to `<html data-mode>` |
| Toasts | `ToastContext` (`useToast().showToast(msg, type, duration)`) |
| A new badge | `components/BadgeMoment.jsx`, beside the routes: `api/client.js` hears the `X-New-Badges` header (`lib/newBadges.js`), the message asks which badge it is |
| Server data | Local `useState` + `useEffect` per page. There is no cache layer. |
| User preferences | `user.preferences` JSON, read through `useAuth().user.preferences` |
| Cross-page hand-off | `sessionStorage` (see the table below) |

Client-side storage keys, excluding session credentials:

| Key | Storage | Purpose |
|---|---|---|
| `theme` | local | The theme: `sky` / `day` / `night` or one of the seven of one colour or the two painted ones (an old `dark` reads as `night`, `light` and anything unknown as `sky`) |
| `scene-time` | local | The picture of a painted theme: `auto` (the default, by the clock), `day` or `night` |
| `menu-position` | local | The device's copy of `preferences.menu_position` (`bottom` / `top` / `left`), read before first paint |
| `menu-side` | local | Whether the left menu is `open` (also when missing) or `closed` on this device, from 80 rem; read before first paint |
| `menu-glass` | local | `clear` when the learner chose Clear glass for the menu; missing or anything else is the frosted glass |
| `sky-body` | local | The learner's sky from `GET /api/core/sky/`, kept for the local date and city |
| `lingaru-ui-language` | local | i18next detector cache |
| `myNotes:splitPct` | local | Editor/preview split (25-75) |
| `lingaru:flashcard-answers:<user id>` | local | Flashcard answers still to send (`lib/flashcardOutbox.js`) |
| `lingaru:unsent-chat:<user id>` | local | Chat messages sent and not answered yet, a day at most, gone at sign-out (`lib/unsentChat.js`) |
| `exam_session_<id>` | session | Exam session payload, handed once from `ExamSection` to `ExamExercise`; without it the page reads the session from the server |
| `grammar_session_<id>` | session | Grammar drill payload, handed once from `GrammarTopic` to `GrammarDrill`; without it the page reads the session from the server |
| `celebrated-streak-<n>` | session | Show the streak confetti once per session |

### API layer

- `api/client.js` holds one Axios instance with `baseURL = import.meta.env.VITE_API_URL || "/api"`, a request interceptor (auth header) and a response interceptor (refresh and retry on 401).
- There is one module per backend app: `agents`, `assistant`, `content`, `dictionary`, `discover`, `documents`, `examPrep`, `gamification`, `grammar`, `media`, `memory`, `myNotes`, `news`, `notes`, `practice`, `progress`, `users`.
- Each function is a thin wrapper that returns the Axios promise. Pages read `res.data`.
- The helpers in `api/` are:
  - `getRandomWords()` (`content.js`): gives the list of words itself, not the response.
  - `pollExamGrading()` (`examPrep.js`): polls async EE/EO grading with a backoff from 500 ms to 1500 ms, a 60 s timeout, and typed errors (`timeout`, `not_found`, `server`, `network`).
- The account calls are in `api/users.js` (`getMe`, `updateMe`, `changePassword`, `logIn`, `createAccount`); the export and the deletion of an account are in `api/account.js`.
- A page reads the one shape its endpoint has (see the spec of the app) and never tries several. What the server says of a failed request is read with `errorText(err, ...fields)` (`lib/serverText.js`).

### Agentic chat rendering

1. The Assistant (`pages/assistant/useSending.js`) POSTs `/assistant/chat/` with `{message, mode, conversation_id}`.
   - `@agent` mentions such as `@vocab` or `@conjugate`: the message goes as it was written, with the key of the last one as `mention`. The server gives that turn its mode and its instruction.
2. Reply prose is split by `splitChatMessage()` (`lib/quizMarkdown.js`). Fenced quiz segments go to `QuizBlock`; the rest goes through `ReactMarkdown`.
3. `reply.blocks[]` goes to `MessageBlocks`, a registry keyed by `block.type`. Unknown types render nothing.
4. `feature_widget` blocks go to `FeatureWidgetBlock`, which picks a widget by `block.widget` and renders it from `components/blocks/inline/`.

## Data model

There are no client-side persistent models. The user object comes from `GET /users/me/`:

| Field | Used for |
|---|---|
| `username`, `email` | Header, Settings |
| `mode` | Landing route, nav filter, chrome theme, onboarding trigger (`null`) |
| `target_language` | Content language, feature availability, scenario and quote sets |
| `ui_language` | i18next language |
| `target_level`, `proficiency_level`, `daily_goal_minutes` | Settings, Topics default level |
| `preferences` | Game lengths and timers, other toggles (see [Mini Games](Mini-Games.md)) |
| `telegram_id` | Settings "linked" badge |

## Configuration

| Variable | Where | Effect |
|---|---|---|
| `VITE_API_URL` | build | API base; defaults to `/api` |
| `VITE_SENTRY_DSN` | build | Enables Sentry; empty leaves the SDK out of the bundle. In Docker, compose passes it to the nginx build from the server `.env` |
| `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_RELEASE`, `VITE_SENTRY_TRACES_SAMPLE_RATE` | build | Sentry tagging and sampling. In Docker the release is the deployed commit SHA |
| Vite dev proxy | `vite.config.js` | `/api` → `http://localhost:8000` on port 5173 |

`VITE_*` values are baked in at build time; they are not read at runtime. See `frontend/.env.example`.

## Working on it

```bash
cd frontend
npm ci
npm run dev        # http://localhost:5173, proxies /api to :8000
npm run lint       # eslint . (warnings do not fail)
npm run build      # dist/
npx playwright test   # visual snapshots of /login and /register (needs a build)
```

- **Production build:** `nginx/Dockerfile` runs `npm ci && npm run build` and copies `dist/` into nginx. `nginx/nginx.conf` falls back to `index.html` for client-side routes.
- **CI:** `ci.yml` runs lint and build. `lighthouse.yml` and `visual-regression.yml` run on PRs to `main` and `dev`.

### Adding a page

1. Create `src/pages/MyPage.jsx` as a default-export function component.
2. Add API functions to the matching `src/api/<app>.js`. Do not call `client` from the page.
3. Register `<Route path="my-page" element={<MyPage/>} />` inside the protected `<Route path="/">` in `App.jsx`.
4. To show the page in a hub:
   - Add `{ to, labelKey, lineKey, hintKey, icon }` to the place's list in `HUB_ITEMS` in `components/shell/places.js`, and the path to that place in `PLACE_PATHS`.
   - Add the `nav.*` label, the `shell.lines.*` line and the `shell.hints.*` words (the left menu's panel) to both `locales/en.json` and `locales/fr.json`.
5. Start with `<PageHeader>`. Use `SkeletonCard` for loading and `EmptyState` for empty data.
6. Use `t()` for every user-visible string (see [Internationalization](Internationalization.md)).
7. If the feature is language-specific, add it to `lib/featureAvailability.js` and wrap entry points in `ComingSoonBadge`.

### Gotchas

- `Layout` re-renders on every navigation because it uses `useLocation`. Keep it light.
- React StrictMode double-invokes effects and state updaters in dev, so updaters must be pure.
- A grammar drill or exam practice page shows a session just started from `sessionStorage`, without a request, and drops that copy (`hooks/useReopenedSession.js`). Every later opening, a reload, a duplicated tab or a new one, reads the session from the server and goes on at the first question without an answer. An answer counts once, the first one; a repeat shows its verdict and, when it was another answer, says so (`ExerciseFeedback`'s `repeat`).

## Known gaps

- No data-fetching or cache layer: each page keeps its own loading, error and data state.
- Several preferences in Settings (for example `quiz_difficulty`, `autoplay_audio`, `dictation_rounds`) have no consumer.
- Assistant: the "Translate" composer button has no action.
