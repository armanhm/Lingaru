# Testing and CI

> How Lingaru is tested locally and in GitHub Actions: backend pytest suite and lint, frontend token check, lint, unit and component tests and build, signed-in smoke tests, the screenshot sweep, Lighthouse, Playwright visual regression, Trivy image scan and Dependabot. Audience: anyone opening a PR.

**Code:** `backend/pytest.ini`, `backend/conftest.py`, `backend/config/settings/test.py`, `backend/pyproject.toml`, `frontend/playwright.config.js`, `frontend/playwright.smoke.config.js`, `frontend/e2e/`, `frontend/vitest.config.js`, `frontend/scripts/{tokens,sweep,checks,icons}/`, `frontend/lighthouserc.json`, `.github/workflows/`, `.github/dependabot.yml` · **Spec:** [specs/infrastructure.md](../specs/infrastructure.md)

## Overview

```mermaid
flowchart LR
  PR[Push to main or dev / any PR] --> CI[ci.yml]
  CI --> CH[changes: which areas changed]
  CH -->|backend or data files| BL[Backend lint: Ruff]
  CH -->|backend or data files| BT[Backend: check, makemigrations --check, pytest + coverage]
  CH -->|frontend files| FE[Frontend: tokens --check, ESLint, node:test, Vitest, vite build, check:build]
  CH -->|frontend files| SM[Signed-in smoke tests: Playwright, made-up API]
  CH -->|Dockerfile or requirements| TV[Trivy image scan, advisory]
  CH -->|nginx files or the frontend lockfile| WI[Web image builds]
  PR -->|PR to main or dev, frontend files| LH[lighthouse.yml]
  PR -->|PR to main or dev, frontend files| VR[visual-regression.yml]
  CI -->|green run started by a push to main| DEP[deploy.yml]
```

## Key concepts

| Term | Meaning |
|---|---|
| `config.settings.test` | Test settings: in-memory SQLite locally, PostgreSQL when the `DB_HOST` environment variable is set (CI), MD5 password hasher, locmem cache, `DEBUG=True` |
| `testpaths = apps services tests` | Default pytest collection roots |
| Baselines | Committed Playwright screenshots in `frontend/e2e/__screenshots__/` |
| Sweep | A local-only Playwright script (`npm run sweep`) that screenshots the whole app and measures contrast, overflow and computed styles; not part of CI |
| Generated tokens | `src/design/tokens.css` and `design/paper.tokens.json`, generated from `src/design/tokens.json` and committed |
| Smoke flow | A short path through the signed-in app in a real browser, with a made-up API (`frontend/e2e/smoke/`) |
| Advisory job | Runs and reports but never fails the pipeline (Trivy findings) |

## How it works

### Backend tests

`backend/pytest.ini`:

| Setting | Value |
|---|---|
| `DJANGO_SETTINGS_MODULE` | `config.settings.test` |
| `python_files` | `tests.py test_*.py *_tests.py` |
| `testpaths` | `apps services tests` |
| `addopts` | `-v --tb=short -p no:locust -p no:relaxed` |

Layout: each app has `apps/<app>/tests/` (or `tests.py` for `dictionary`). Service-layer tests live in `services/{llm,memory,rag,stt,tts}/tests/`.

Shared fixtures in `backend/conftest.py`:

| Fixture | Returns |
|---|---|
| `user_data` | dict with username, email, password |
| `create_user` | a saved `User` |
| `api_client` | `rest_framework.test.APIClient` |
| `authenticated_client` | `api_client` with `force_authenticate(create_user)` |
| `user` | a saved learner from `UserFactory` (a test file may still define its own `user`) |

Factories live in `backend/tests/factories.py` (factory-boy). `UserFactory()` gives a learner with a unique username and email, the password `DEFAULT_PASSWORD` and `target_language="fr"`; pass any field to override it, for example `UserFactory(target_language="en", telegram_id=4242)`.

Plugins in `requirements-dev.txt` (the production image installs the hashed `requirements.txt` only): `pytest-django`, `pytest-cov`, `pytest-asyncio` (bot handlers), `factory-boy`.

### Run locally

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt

pytest                                # apps/, services/ and tests/ (testpaths)
pytest services                       # service-layer tests (explicit path)
pytest apps services --cov=apps --cov=services --cov-report=term
pytest apps/assistant -k blocks       # one area

ruff check . && ruff format --check .  # same as CI lint
python manage.py makemigrations --check --dry-run
```

Frontend:

```bash
cd frontend
npm ci
npm run tokens -- --check             # generated design tokens are up to date
npm run lint
npm run test:unit                     # node:test: lib, token and contrast, sweep, icon rule tests
npm test                              # Vitest + Testing Library component tests
npm run build
npm run check:build                   # after build: the dev gallery is not in dist/
npx playwright install chromium       # once, and after a new Playwright version: the browser of the next two
npm run test:smoke                    # needs a build first; its own server on :5211 (SMOKE_PORT)
npm run test:visual                   # needs a build first; boots vite preview on :4173
npm run test:visual:update            # accept new baselines after an intentional UI change
```

### Frontend tests

| Suite | Command | What it runs |
|---|---|---|
| Component tests | `npm test` (`vitest run`) | Vitest with Testing Library in `jsdom` (`frontend/vitest.config.js`): every `src/**/*.test.jsx`, set up by `src/test/setup.js` (jest-dom matchers, cleanup after each test). Today these cover the `components/ui/` library, the toast context, the app shell (`Layout`) and the Settings mode card. |
| Node unit tests | `npm run test:unit` | `node --test` over `src/lib/*.test.js`, `scripts/tokens/*.test.mjs`, `scripts/sweep/*.test.mjs`, `scripts/icons/*.test.mjs`, `scripts/scenes/*.test.mjs` and `scripts/checks/*.test.mjs`: equal keys in the two locale files, the guard against hard-coded texts (see [Internationalization](Internationalization.md)), the save queue, the sheet route and mark helpers (including the 13-character limit on mark names), the token generator, the contrast ratios of every pair listed in `tokens.json` (fails if a pair drops below 4.5:1, or 3:1 for borders), the sweep's argument parsing and probe comparison, and the icon drawing rule (every drawing in `defs.js` is checked: see [Frontend Design System](Frontend-Design-System.md)). |
| Token freshness | `npm run tokens -- --check` | Regenerates `tokens.css` and `paper.tokens.json` in memory from `tokens.json` and fails if the committed files differ. Fix with `npm run tokens`. |
| Build guard | `npm run check:build` | After `npm run build`: fails if the marker `data-ui-gallery` is in any `dist/assets/*.js`, i.e. the dev-only `/dev/ui` gallery leaked into production. Also fails if a rule in `dist/assets/*.css` has only one of `backdrop-filter` and `-webkit-backdrop-filter`: in the source the prefixed line goes first, or the build drops the plain one. Exits with an error if `dist/assets` does not exist. |
| Signed-in smoke tests | `npm run test:smoke` | See [Signed-in smoke tests](#signed-in-smoke-tests). |
| Visual regression | `npm run test:visual` | See [Visual regression](#visual-regression). |

### Signed-in smoke tests

`frontend/e2e/smoke/signed-in.spec.js` walks through the built app in Chromium as a signed-in learner, six flows in under twenty seconds: signing in to Today; a chat message, its reply and its correction; a note that saves itself and is there when opened again; a mini game to its result and the badge it earns; an exercise opened from Practice, answered and left; an expired token renewed unseen, then an ended session that asks to sign in and leads back to the page. No backend runs.

| File | What it does |
|---|---|
| `e2e/support/mockApi.js` | The made-up API: an invented learner and answers in the backend's shapes. It keeps what is written to it for the length of a test. |
| `e2e/support/smokeTest.js` | The `test` to import in a flow. It answers `/api` through `page.route`, starts signed in (`test.use({ signedIn: false })` turns that off) and fixes the clock. |
| `e2e/support/server.mjs` | Serves `dist/` compressed as nginx does. It has no proxy, so a test can never reach a real backend. |

A flow also fails when the app calls the API for something that has no mock (`calls without a mock`: add the route to `mockApi.js`), asks another site for anything but the fonts, or throws an error nothing catches. After the last step it waits until the page has come to rest, so a late call counts too.

`backend/tests/test_smoke_mock.py` keeps the made-up API near the real one: it sends the same calls to both (the mock through `node`) and compares the statuses, refusals included, and the names of the fields. A new route in `mockApi.js` gets its call there. Not compared: the values, a part that one side leaves empty, and `GET /core/today/`, whose session the backend builds with a language model.

A new flow finds things by role and name, waits for what shows (never for a time) and is worth its place only if its failure means the app is broken for everyone; details belong in component tests. In CI the trace of a failed flow is in the `smoke-traces` artifact: `npx playwright show-trace <trace.zip>`.

### Screenshot sweep

`npm run sweep` (`frontend/scripts/sweep/`, full notes in its `README.md`) is a manual before/after check for UI work. It is not run in CI because it needs a running backend and a seeded account.

What it records for each route (dashboard, topics, practice/srs, assistant, agents, discover, news, dictionary, grammar, exam-prep, mini-games, our-notes, my-notes, progress, settings, plus `login` logged out), in light and dark at desktop (1440x900) and mobile (390x844):

- a screenshot (`<route>-<theme>-<viewport>.png`);
- the number of axe `color-contrast` violations;
- whether the page overflows horizontally;
- the font of the first `h1`;
- how many elements still animate under `prefers-reduced-motion: reduce` (one extra mobile pass per route);
- computed-style probes (colours, radii, shadow, size, padding, hover and focus states) of small snippets built from the app's real class strings, written to `probes.json`.

Setup: Node 22.12 or newer, a seeded backend (see [Getting Started](Getting-Started.md) and [Content Data Pipeline](Content-Data-Pipeline.md)) on `http://127.0.0.1:8000`, a demo user whose `mode` is already set, the frontend dev server (`npx vite --port 5173`, which proxies `/api`), and `npx playwright install chromium` once.

Credentials are read from the environment, never from files:

| Variable | Meaning |
|---|---|
| `SWEEP_BASE_URL` | Frontend URL, default `http://localhost:5173` |
| `SWEEP_USER` | Seeded demo username (required) |
| `SWEEP_PASSWORD` | Its password (required; set it in your shell, do not commit it) |

```bash
cd frontend
# baseline
SWEEP_USER=<demo user> SWEEP_PASSWORD=<its password> npm run sweep -- --out sweep-out/baseline
# after a change, compared with the baseline
SWEEP_USER=<demo user> SWEEP_PASSWORD=<its password> \
  npm run sweep -- --out sweep-out/after --compare sweep-out/baseline
```

| Option | Effect |
|---|---|
| `--out <dir>` | Output directory (required). With `--compare` it must differ from the compared one. |
| `--compare <dir>` | Adds a `diffRatio` per screenshot (pixelmatch) and compares `probes.json` with the one in `<dir>`; any probe mismatch makes the run exit non-zero. Contrast and overflow are not failures: compare `report.json` with the baseline's by hand. |
| `--probes-only` | Run only the probes pass and write only `<out>/probes.json`; lets you add probes to an older baseline. |
| `--record-probes` | With `--compare`, for a change that alters the look on purpose: record the probes without comparing them. Not valid with `--probes-only` or without `--compare`. |

Output goes to `frontend/sweep-out/` (git-ignored; keep your baseline directory). The sweep freezes the clock, seeds `Math.random` and stubs the "word of the day" so that an unchanged build compares at a `diffRatio` under 0.005.

### External APIs in tests

Tests must not call live Gemini, Groq, gTTS or Telegram. Mock at the provider boundary: `services.llm.factory.create_llm_router`, `services.stt.groq_whisper.GroqWhisperProvider`, `services.tts.service.get_or_create_audio`. Settings read keys with python-decouple, which looks for a `.env` file in parent directories. A developer's repo-root `.env` with real keys is therefore visible to a local test run, while CI has none. A test that passes locally but needs network will fail in CI, and a missing mock can spend real quota locally.

Celery: `config.settings.test` does not enable eager mode. Code paths that call `.delay()` / `apply_async()` should be patched, or the test should call the task function directly.

### CI workflows

| Workflow | Trigger | Jobs | Blocking |
|---|---|---|---|
| `ci.yml` (CI) | push to `main`, `dev`; every PR (any base branch, so stacked PRs are checked); manual; weekly schedule (Monday); `concurrency` cancels superseded runs of the same kind | `changes`: lists the changed files through the GitHub API and decides which jobs below run (see "Skipping unaffected jobs") | yes |
| | | `backend-lint`: Ruff check and format check (Python 3.12) | yes |
| | | `backend`: `pip install -r requirements-dev.txt`, lock-file freshness check (`pip-compile`), `manage.py check`, `makemigrations --check --dry-run`, `pytest --cov=apps --cov=services`, PR coverage comment (`MishaKav/pytest-coverage-comment`) | yes |
| | | `frontend`: one job, one `npm ci`: `npm run tokens -- --check`, `npm run lint`, `npm run test:unit`, `npm test`, `npm run build`, `npm run check:build` (Node version from `frontend/.nvmrc`) | yes |
| | | `smoke`: in the Playwright image, `npm ci`, `npm run build`, `npm run test:smoke`; uploads the traces on failure (14 days) | yes |
| | | `video`: `npm ci`, `npm test`, `npm run check` in `video/` (the lesson videos: script check, timings, theme; nothing is rendered; Node version from `video/.nvmrc`) | yes |
| | | `security-scan`: build backend image, import its native modules, Trivy scan for CRITICAL/HIGH with known fixes, table output; on PRs only when the image's inputs change | no for findings (`exit-code: 0`); a failed build or import fails the job |
| | | `web-image`: `docker build -f nginx/Dockerfile .` (the production web image, not pushed); on PRs only when `nginx/**`, the frontend lockfile, `frontend/.nvmrc` or `.dockerignore` change | yes |
| `lighthouse.yml` | PR to `main`, `dev` that touches `frontend/`; manual; superseded runs are cancelled | build, Lighthouse on `/login`, `/register` and `/today` signed in (desktop preset); scores written to the step summary | yes for the script size and accessibility, for the PR check; the other scores only warn |
| `visual-regression.yml` | PR to `main`, `dev` that touches `frontend/`; manual; superseded runs are cancelled | install Chromium, build, `npm run test:visual`; uploads `playwright-report/` on failure (14 days) | yes, for the PR check |
| `deploy.yml` | `CI` completed on `main`; manual | SSH deploy, see [Deployment and Operations](Deployment-and-Operations.md) | n/a |

Every job in `ci.yml`, `lighthouse.yml` and `visual-regression.yml` has a `timeout-minutes` limit (the deploy job has none), and those workflows run with a read-only token unless a job asks for more (only the backend job, for its PR coverage comment).

#### Skipping unaffected jobs

On pull requests, the `changes` job classifies the changed files and each other job runs only when its area changed. Pushes to `main` and `dev`, manual runs and the weekly scheduled run always run every job: the deploy workflow treats a green CI run on `main` as "this commit passed every check", and an earlier push may have failed or been cancelled.

| Changed path | Jobs that run |
|---|---|
| `backend/**`, `data/**` | `backend-lint`, `backend` |
| `backend/Dockerfile`, `backend/requirements*` | `backend-lint`, `backend`, `security-scan` |
| `.dockerignore` | `backend-lint`, `backend`, `security-scan`, `web-image` |
| `frontend/**` | `frontend`, `smoke` |
| `frontend/package.json`, `frontend/package-lock.json`, `frontend/.nvmrc` | `frontend`, `smoke`, `web-image` |
| `nginx/**` | `web-image` |
| `video/**` | `video` |
| `frontend/src/design/tokens.json` | `frontend`, `smoke`, `video` |
| `frontend/e2e/support/mockApi.js` | `backend-lint`, `backend`, `frontend`, `smoke` |
| `data/grammar_booster_fr.json` | `backend-lint`, `backend`, `video` |
| `.github/workflows/ci.yml` | all |
| `docs/**`, `scripts/**`, other `.github/**` files, `*.md`, `LICENSE`, `.gitignore` | none |
| anything else (for example `docker-compose.yml`) | `backend-lint`, `backend`, `frontend`, `smoke` |

If the file list cannot be read (API error) or the pull request changes 3000 or more files, every job runs.

The Node version for CI lives in `frontend/.nvmrc` (22). The two Dockerfiles that build the frontend name `node:22-alpine` themselves; change all three together.

CI env for the backend job: `DJANGO_SETTINGS_MODULE=config.settings.test`, a dummy `DJANGO_SECRET_KEY`, `DEBUG=True`.

### Lighthouse

`frontend/lighthouserc.json` audits `/login`, `/register` and `/today` once each. `e2e/support/server.mjs --signed-in` serves the built app with the made-up API of the [smoke tests](#signed-in-smoke-tests) and stores that learner's tokens as `/today` opens. `npm run check:lighthouse` then fails if a page ended at another address (the sign-in form), if a request to the app or its API failed (an error state, a call without a mock) or if the page threw an error: such a page loads less script and would pass every budget. If Chrome or Lighthouse itself crashes, the workflow tries once more.

On your own computer (it needs Chrome):

```bash
cd frontend
npm run build
npx @lhci/cli@0.14.x collect          # its own server on :5211; writes .lighthouseci/ (git-ignored)
npm run check:lighthouse
npx @lhci/cli@0.14.x assert           # the budgets
```

| What | Limit | Level |
|---|---|---|
| Scripts on `/today`, compressed | 300,000 bytes (281,477 on 25 December 2026) | error |
| Scripts on `/login` and `/register`, compressed | 270,000 bytes (253,312 on 25 December 2026) | error |
| Accessibility | 0.85 | error |
| Performance | 0.70 | warn |
| Best practices | 0.80 | warn |
| SEO | 0.80 | warn |
| Errors in the console | none | warn |

The script size is the same in every run of a build, so it can fail a pull request. The performance score is not (0.82 to 1.00 for the same build on one laptop), so it only warns. When a budget fails, first look for a library or a page that joined the first load; raise the limit only for a growth that is wanted.

Reports upload to Lighthouse `temporary-public-storage`.

### Visual regression

`frontend/playwright.config.js`: Chromium only, 1280x800, `en-US`, UTC, light scheme, 1 worker, no retries, `maxDiffPixelRatio: 0.02`. `webServer` runs `npm run preview -- --port 4173`. `frontend/e2e/visual.spec.js` covers the unauthenticated `login` and `register` pages. Authenticated pages and the dev gallery are not covered by it: the manual [screenshot sweep](#screenshot-sweep) is how they are checked.

Screenshots are platform-sensitive. If you regenerate baselines on macOS they may differ from CI (Ubuntu); regenerate in CI or in a Linux container when diffs are only font rendering.

### Trivy

The `security-scan` job builds `backend/Dockerfile` as `lingaru-backend:scan` and scans the image (OS packages and Python deps), filtered to `CRITICAL,HIGH` with `ignore-unfixed: true`. Findings appear in the job log only; the SARIF upload is disabled. On pull requests the job runs only when `backend/Dockerfile`, `backend/requirements*`, `.dockerignore` or `ci.yml` changes. It always runs on pushes to `main`, on manual runs and on the weekly scheduled run, because the base image tag floats, requirement ranges can resolve to newer versions, and the advisory database changes daily. Since the image has no compiler, the build is also the check that every dependency still installs from a wheel, and a step imports the modules with native parts (`psycopg2`, Pillow, `cryptography`, `pydantic_core`) so a missing runtime library fails in CI, and another asserts that the image runs as a non-root user and has no `pytest`.

### Dependabot

`.github/dependabot.yml` puts every ecosystem except pip and the lesson videos into one multi-ecosystem group named `weekly`, so those version updates arrive as a single pull request per week (Dependabot's weekly check runs on Monday). The pip ecosystem has its own weekly PR, so a slow Python review does not hold up the group. Dependabot bumps `backend/requirements.in` and re-runs pip-compile on `backend/requirements.txt` itself, so that PR arrives with a matching lock (details in [Deployment and Operations](Deployment-and-Operations.md#updating-the-dependency-lock)).

| Ecosystem | Directory | Ignored |
|---|---|---|
| pip | `/backend` | nothing (own PR, outside the group) |
| npm | `/frontend` | ESLint and `@eslint/js` majors; `@playwright/test` entirely (its version is tied to the container image of the visual regression and the smoke tests) |
| npm | `/video` | nothing (own monthly PR, outside the group, so all Remotion packages move together) |
| github-actions | `/` | nothing |
| docker | `/backend` | Python image major and minor versions |
| docker | `/nginx` | Node image majors |
| docker-compose | `/` | Postgres and Redis image majors |

The combined PR includes major versions. If one update in it breaks CI, take that package out with a comment on the PR (`@dependabot ignore <dependency> major version`) or add an `ignore` rule, and Dependabot rebuilds the PR without it. Security updates are not on this schedule: they can open their own PR at any time.

### Lint config

- Ruff (`backend/pyproject.toml`): target py312, line length 100, rules `E F I B W`, ignores `E501 B008 B904`, per-file ignores for tests, settings, management commands and views. Migrations are excluded.
- ESLint 9 flat config (`frontend/eslint.config.js`) with react, react-hooks and react-refresh plugins. There are no lint rules yet for arbitrary font sizes or off-token palette classes (see [Frontend Design System](Frontend-Design-System.md)).

## Working on it

- New app: put tests in `apps/<app>/tests/test_*.py`. Use the `authenticated_client` fixture for API tests.
- New service module: put tests under `services/<svc>/tests/`, and run them with `pytest services` (see Gotchas).
- Changed a model: commit the migration, or the `makemigrations --check` step fails.
- Intentional UI change on `/login` or `/register`: update the baselines in the same PR.
- Changed a design token: edit `frontend/src/design/tokens.json`, run `npm run tokens` and commit the generated files, or the `tokens --check` step fails.
- Wider visual change: run `npm run sweep` before and after and compare the reports and screenshots (see [Screenshot sweep](#screenshot-sweep)).
- New `components/ui/` component: add a `*.test.jsx` next to it and a section in the dev gallery (`src/pages/dev/`).
- PR from a branch: coverage is posted as a PR comment by the `backend` job.

## Gotchas

- A bare local `pytest` uses in-memory SQLite, while CI and production use PostgreSQL 16. Postgres-specific behaviour (JSON lookups, constraints, ordering) is exercised in CI only; set `DB_HOST` (and the other `DB_*` variables) to run locally against Postgres.
- CI installs frontend dependencies with plain `npm ci`; the nginx image build uses `npm ci --no-audit --no-fund`.
- `npm run test:unit` and `npm test` are separate runners with separate file patterns: `node:test` files end in `.test.js` or `.test.mjs`, Vitest files in `.test.jsx`. A test in the wrong place is silently not run.
- `src/test/setup.js` ends every `findBy`, `waitFor` and user-event call with React's pending effects, so a test may look at once for what an effect does. Without it a slow runner failed tests at random.
- The sweep needs `SWEEP_USER` and `SWEEP_PASSWORD` and a running seeded backend; it fails immediately without them.

## Known gaps

- Trivy findings are advisory and never fail a build; nor do the Lighthouse scores for performance, best practices and SEO.
- No dependency audit step (`pip-audit` / `npm audit`) in CI.
- Visual regression covers only two public pages; the sweep covers the rest but runs by hand, not in CI.
- Vitest covers the `components/ui/` library, the toast context, the shell and one Settings test; most pages have no component tests.
- No end-to-end tests against a running backend: the smoke tests use a made-up API.
- The `backend` job's lock check runs pip-compile with the pip-tools version Dependabot documents (7.5.3). If a Dependabot pip PR ever fails it (for example after Dependabot moves to a newer pip-tools), regenerate the lock by hand (command in [Deployment and Operations](Deployment-and-Operations.md#updating-the-dependency-lock)) and push to the PR branch.
- GitHub Actions are pinned by tag rather than commit SHA, except the Trivy action, which is pinned to the commit of a release.
- The README describes CI steps (filesystem Trivy scan, Playwright e2e in CI) that differ from the workflows above.
