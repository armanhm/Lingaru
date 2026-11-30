# Design versions

A record of how Lingaru has looked, how it looks now, and what is being explored next. Each version has a folder with screenshots and a short description, so an older look can be compared with a newer one, or brought back.

The technical reference for the current look is `docs/specs/design-system.md` and `docs/wiki/Frontend-Design-System.md`. This folder is the history and the plan.

| Version | Name | Status | Period | Folder |
|---|---|---|---|---|
| v0 | Original | Replaced | until 24 November 2026 | [v0-original](v0-original/README.md) |
| v1 | Paper | **Current** (on `main`) | since 24 November 2026 | [v1-paper](v1-paper/README.md) |
| v2 | Cahier (working name) | Being designed | started 29 November 2026 | [v2-exploration](v2-exploration/README.md) |

## How this record is kept

- **A new version** starts when the look changes on purpose across the app, not for single-page fixes.
- **Screenshots** are the same seven views for every version, so versions can be compared side by side: Dashboard (light, dark, phone), Topics, Progress, Settings and Login. They are taken with the screenshot sweep (`npm run sweep` in `frontend/`, see `docs/wiki/Testing-and-CI.md`) against the same seeded account.
- **Each version's README** says what the look is, what it is built from (colours, type, icons, layout ideas), what was decided and why, and what was left unfinished.
- **Explorations** keep every option that was shown, including the ones not chosen, with the date. A direction that loses today may be the starting point for a later version.
- **Getting an old version back:** each README names the last commit that had that look.

## Ideas for later versions

Nothing is parked here yet. Directions that are shown but not chosen in an exploration are listed in that exploration's README; move them here when the exploration closes.
