# v1: Paper

**Status:** replaced (v2 and then v3 build on its tokens and components); it was current on `main` from 24 November 2026 (pull requests #181 to #187).
**Last commit checked for these screenshots:** `c048d4c`.

## What it is

The owner's brief was "calm and focused, like Duolingo but more grown-up". Paper is one look for every mode:

- **Colour:** warm off-white paper (`#F6F3EC`) with slightly lighter cards, near-black ink for text, and one deep blue (`#2340B8`) for the main action, links and focus. Green and red appear only for right and wrong answers. A dark version ("ink paper") mirrors every colour. (On 30 November 2026, in v2, Paper's warm dark theme was replaced by a neutral blue-black one; the screenshots here stay as the historical record.)
- **Type:** Instrument Serif at regular weight for page titles and the word in focus; Inter for everything else.
- **Shape and depth:** borders, not shadows. Radius 10, 12 and 16. One soft shadow, only for dialogs, drawers and toasts.
- **Motion:** short colour transitions; nothing moves when the system asks for reduced motion.
- **Icons:** Lucide line icons in the navigation and in the new components.
- **Components:** buttons, cards, badges, form fields, dialogs, drawers, tabs, toasts, progress bars and the answer feedback panel, in `frontend/src/components/ui/`, shown on the development-only gallery page `/dev/ui`.
- **Shell:** the sidebar and phone menu.

All colours, sizes and radii come from one file, `frontend/src/design/tokens.json`.

## What v1 did not do

v1 changed the colours, the type, the components and the frame around the pages. It did not redesign the pages themselves:

- Most screens are still grids of similar rounded cards.
- Pages still use emoji as icons (trophies, flames, books).
- The Dashboard keeps a dark hero card and a radar chart from v0, and shows sample numbers.
- Hard-coded colours and sizes remain inside many pages.

These are the starting points for v2.

## Screenshots

| View | File |
|---|---|
| Dashboard, light | ![Dashboard](dashboard-light-desktop.png) |
| Dashboard, dark | ![Dashboard dark](dashboard-dark-desktop.png) |
| Dashboard, phone | ![Dashboard phone](dashboard-light-mobile.png) |
| Topics | ![Topics](topics-light-desktop.png) |
| Progress | ![Progress](progress-light-desktop.png) |
| Settings | ![Settings](settings-light-desktop.png) |
| Login | ![Login](login-light-desktop.png) |
