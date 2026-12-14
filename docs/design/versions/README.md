# Design versions

A record of how Lingaru has looked, how it looks now, and what is being explored next. Each version has a folder with screenshots and a short description, so an older look can be compared with a newer one, or brought back.

The technical reference for the current look is `docs/specs/design-system.md` and `docs/wiki/Frontend-Design-System.md`. This folder is the history and the plan.

| Version | Name | Status | Period | Folder |
|---|---|---|---|---|
| v0 | Original | Replaced | until 24 November 2026 | [v0-original](v0-original/README.md) |
| v1 | Paper | Replaced (its tokens and components are the base of v2 and v3) | 24 November 2026 to 13 December 2026 | [v1-paper](v1-paper/README.md) |
| v2 | Cahier | Replaced by v3 on this branch's merge; its pieces are still used by pages not yet redesigned | 29 November 2026 to 13 December 2026 | [v2-cahier](v2-cahier/README.md) |
| v3 | Sky | **Current** from this branch's merge: the foundation (sky, glass, menu, Today) is built; page groups follow | since 13 December 2026 | [v3-sky](v3-sky/README.md) |

## How this record is kept

- **A new version** starts when the look changes on purpose across the app, not for single-page fixes.
- **Screenshots** are the same seven views for every version, so versions can be compared side by side: Dashboard (light, dark, phone), Topics, Progress, Settings and Login. They are taken with the screenshot sweep (`npm run sweep` in `frontend/`, see `docs/wiki/Testing-and-CI.md`) against the same seeded account.
- **Each version's README** says what the look is, what it is built from (colours, type, icons, layout ideas), what was decided and why, and what was left unfinished.
- **Explorations** keep every option that was shown, including the ones not chosen, with the date. A direction that loses today may be the starting point for a later version.
- **Getting an old version back:** each README names the last commit that had that look.

## Ideas for later versions

- **Directions not taken** (from the 29 November 2026 exploration, kept in [v2-cahier](v2-cahier/README.md)): **Lignes**, learning as a journey on a network, one colour per skill and a session as a route with stops; and **Deux encres**, a print shop with two inks, blue and mustard, that make a third colour where they overlap, with French letters as the artwork.
- **Going further with the notebook** (the option shown on 29 November 2026 and not chosen): handwritten-style corrections on answers, tabs for sections, and a page-turn between steps.
- **A richer scoring system than XP alone** (the owner's idea, 29 November 2026, for a later step): collectible cards, some of them rare, and achievements to unlock. They would be the app's own cards, not another product's characters or art. A possible fit, suggested but not yet agreed: the French school tradition of "bons points" and "images" (the good-conduct tokens and pictures a teacher hands out), which would sit well with the notebook and the teacher's marks.
