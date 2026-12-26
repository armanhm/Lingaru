# Conventions

> The rules every change to Lingaru follows: code layout, naming, language scoping, git workflow and docs. If a convention here disagrees with the code, the code is wrong or this page is stale: open an issue.

**Related:** [Architecture](Architecture.md) · [Testing and CI](Testing-and-CI.md) · [`CONTRIBUTING.md`](../../CONTRIBUTING.md)

## Git workflow

| Rule | Detail |
|------|--------|
| Branch from `main` | `<type>/<short-slug>`: `feat/`, `fix/`, `perf/`, `refactor/`, `docs/`, `test/`, `chore/`, `hotfix/`, `style/` |
| Commits | [Conventional Commits](https://www.conventionalcommits.org/) with an optional scope: `feat(assistant): ...`, `fix(topics): ...` |
| PRs | One coherent change per PR. Link the issue (`Closes #123`). Squash on merge; the PR title becomes the commit subject. |
| CI must be green | Ruff, pytest, ESLint, build, Trivy, Playwright. See [Testing and CI](Testing-and-CI.md). |

## Backend (Django)

### Where code goes

| Kind of code | Location |
|--------------|----------|
| A bounded domain (models, views, serializers, urls, admin, tasks) | `backend/apps/<domain>/` |
| Business logic used by views, tasks or the bot | `apps/<domain>/services.py` (or a `services/` package). Views stay thin: parse, call a service, serialize. |
| Cross-app infrastructure (LLM, TTS, STT, RAG, memory extraction) | `backend/services/<name>/` |
| Periodic or slow work | `@shared_task` in `apps/<domain>/tasks.py`; schedule in `config/celery.py` / `CELERY_BEAT_SCHEDULE` |
| Content seeding | Data in `data/*.json|csv`, loader in `apps/<domain>/management/commands/seed_*.py` |

### Rules

- **Language scoping.** Every content model has a `language` field. Querysets for user-facing content filter on `request.user.target_language`. LLM prompts are looked up per language via `services/llm/prompts.get_system_prompt(language, mode)`; never index `SYSTEM_PROMPTS` directly.
- **Ownership scoping.** Anything user-owned is fetched through `request.user` (for example `Model.objects.filter(user=request.user)`), never by bare primary key.
- **Admin lists** of a model with a `language` show it and filter by it (`backend/tests/test_admin_language.py`).
- **XP and streaks** go through `apps/gamification/services.py` (`record_activity`). Do not write `UserStats` directly.
- **SRS.** When a flashcard comes back is decided in `apps/progress/scheduling.py` (FSRS), applied by `schedule` (`apps/progress/services.py`). The words and traps a session asks about use the same model (`apps/core/learner/state.py`). SM-2, for the other map points and grammar topics, lives in `apps/core/sm2.py`. Which cards a learner sees today is decided only in `apps/progress/daily.py`: never count due cards yourself.
- **Input.** A wrong value is a 400 with a readable `detail` or field error, or the documented default, never a 500. Read query parameters with `count_param`, `text_param` and `choice_param`, and a text of the body with `text_field` (`apps/core/params.py`); use a serializer for more. A JSON body is always an object: `JSONObjectParser` (`apps/core/parsers.py`) refuses the rest. `backend/tests/test_bad_input.py` sends wrong input to every endpoint and fails on one it does not know; an endpoint that reads no body, or a file, is left out there by its name.
- **Lists.** A paged list has the DRF form `{count, next, previous, results}`, and anything more goes beside it (`topics` in `/api/news/`). It is ordered with a unique last key (`-created_at`, then `-id`), also when it is annotated or only cut (`[:20]`): `backend/tests/test_list_order.py`. A small complete list stays a bare array.
- **Time.** Store UTC (`timezone.now()`); the frontend formats for display.
- **Queries.** Use `select_related` / `prefetch_related` for anything rendered in a list; add an index for any new hot filter.
- **External calls** (LLM, HTTP, RSS) need a timeout and must not run while a DB transaction is open.
- **Tests** live in `apps/<app>/tests/` and must not call real external APIs: mock the provider.

### Style

- Ruff lint + format, config in `backend/pyproject.toml` (line length 100, double quotes).
- Comments explain the non-obvious *why*, not the *what*.

## Frontend (React)

- One file per route in `src/pages/`, registered in `App.jsx`.
- All HTTP goes through the Axios client in `src/api/` (it attaches the JWT and handles refresh). No raw `fetch`.
- UI chrome strings go in `src/locales/{en,fr}.json` and are read with `useTranslation()`. Learning content is never translated by i18n. `npm run test:unit` fails on a text written in the code (see [Internationalization](Internationalization.md)).
- Use the design tokens (CSS variables / Tailwind theme) rather than hard-coded colours or pixel font sizes. See [Frontend Design System](Frontend-Design-System.md).
- ESLint must pass with no new warnings.

## Writing

- **No em-dashes** (the Unicode long dash) in user-facing strings, docs or commit messages. Use ` -- ` or `:`.
- Docs live in `docs/`:
  - `docs/wiki/`: how things work and how to work on them. Mirrored to the GitHub Wiki by `scripts/sync_wiki.sh`; edit here, never in the Wiki UI.
  - `docs/specs/`: the contract each domain honours (API, data model, rules). Update the spec in the same PR that changes behaviour.
  - `docs/superpowers/`: historical phase plans and design docs. Read-only history.
- A PR that adds or changes an endpoint updates the matching spec's API section.

## Security

Never commit secrets. `.env` is gitignored; `.env.example` holds placeholders only. Report vulnerabilities privately as described in [`SECURITY.md`](../../SECURITY.md), not as public issues.
