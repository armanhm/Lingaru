# Spec: Design System

Status: Current (the "Sky" look, v3, 2026-12, on the Paper foundation; the "Cahier" notebook of 2026-11 is the previous look and is still used by pages not yet redesigned) · Owner: @armanhm · Wiki: [Frontend Design System](../wiki/Frontend-Design-System.md)

This spec describes the design system as it exists in code. The current look is **Sky** (the section "The sky look", before section 1). Paper is the base (colours, type, components); Cahier, the French school notebook, is the previous look (section 3.10, kept because pages still use its pieces). The design of the Cahier kit is in [`docs/superpowers/specs/2026-11-29-cahier-kit-design.md`](../superpowers/specs/2026-11-29-cahier-kit-design.md); where the two differ, this file describes what was built. Section 2.2 records what happened to each target (T-1 to T-14) that the Phase-0 audit set before the overhaul. The audit's original measurements are kept in section 5 as the "before" picture.

## The sky look (current design)

Sky is v3 of the look, built on the Paper token source and component library. The background is the learner's own sky: it follows their city's real time of day and weather. Content sits on frosted-glass panels with rounded corners, in one typeface (Onest). A floating glass menu with five places replaces the sidebar. The design is in [`docs/superpowers/specs/2026-12-13-sky-redesign-foundation-design.md`](../superpowers/specs/2026-12-13-sky-redesign-foundation-design.md); where the two differ, this section describes what was built. Pages not yet redesigned keep their Cahier or Paper layout on one glass sheet (below).

### The sky engine

`frontend/src/lib/sky.js` is pure: `skyFor({ nowMs, sky })` gives `{ phase, weather, dark }`. Everything is compared as UTC instants. An hourly entry that is not an object (the body is also read back from storage) is skipped.

**Inputs.** The current time, and the body of `GET /api/core/sky/` (sun times as UTC instants, a `polar` flag and the hourly weather codes; see [Core](core.md)). The server answers `{ "available": false }` when the learner has no city or the forecast fails.

**Phases and their boundaries.** Five phases, from the city's sunrise and sunset, with a 20 minute edge on each side of both:

| Phase | From | To |
|---|---|---|
| `dawn` | 20 min before sunrise | 20 min after sunrise |
| `morning` | 20 min after sunrise | one third of the way from sunrise to sunset |
| `day` | the end of morning | 20 min before sunset |
| `evening` | 20 min before sunset | 20 min after sunset |
| `night` | 20 min after sunset | 20 min before the next sunrise |

The living sky is `dark` only at `night`. The other dark looks are themes the learner chooses (see [The themes](#the-themes)).

**Polar days.** When the server flags a day without sunrise or sunset (`polar` is `day` or `night`; it sends no sun times then), the phase is `day` or `night` for the whole day.

**Weather groups.** The hourly code for the current hour (the latest at or before now; the first of the day if none) maps to one group: `clear` (the default, also for a missing code), `cloudy` (WMO 2 and 3), `fog` (45, 48), `rain` (51 to 67, 80 to 82), `snow` (71 to 77, 85, 86) and `storm` (95 to 99). Weather never changes the phase; it tints the sky colours.

**Fallback.** Without a city, after a failed request or with a body that cannot be used, the sun times are 07:00 and 19:00 in the browser's local time and the weather is `clear`. The learner always has a sky.

### The themes

`SkyContext` (`frontend/src/contexts/SkyContext.jsx`, which replaced `ThemeContext`) keeps the learner's choice in `localStorage` under the old key `theme`. Values:

| Group | Themes | Hour | Weather |
|---|---|---|---|
| Follow the sky | `sky` (the default) | live | live |
| Light | `day` | always the day phase | live |
| Light | `afternoon`, `garden`, `lilac`, `mist` | one colour | none |
| Dark | `night` | always the night phase | live |
| Dark | `charcoal`, `black`, `forest` | one colour | none |
| Painted | `mountains`, `japanese-garden` | a picture by day and one by night | none |

**Migration:** a stored `dark` reads as `night` and a stored `light` as `sky`; any other unknown value reads as `sky`. The choice stays on the device.

**One list.** `sky.themes` in `tokens.json` is the only place that lists the themes of one colour. `npm run tokens` generates their CSS and `src/design/themes.js` (every theme in the order of Settings, its mode, whether it is `fixed`, and the colours of its preview). The provider, Settings and the kit read that file. The pre-paint script in `index.html` cannot import it, so it has its own short copy, and a test runs it against the provider for every theme. To add a theme: add it to `sky.themes`, run `npm run tokens`, add its name to `settings.sky.themes` in both locale files and its id to the script; the tests name whatever is missing.

**How a theme is drawn.** It takes the place of the phase: `data-sky-phase="garden"`, with `data-sky-weather="clear"`. A light theme is only a sky and wears the light surfaces. A dark one sets `.dark` as well and names its own surfaces, so that none of the night's blue is left: the fills of glass, sheet and menu, the solid stand-ins used without blur (`card`, `sheet`, `menuSolid`, and the chat bubble's, mixed from them), the canvas, the lines, the four dark steps of the `surface` ramp, the newsprint, the open marks of the path (`draw-open`), the chosen item of a list or tile of a quiz (`item-chosen`) and a button under the pointer (`control-hover`). By default these last two are the sheet's fill (`index.css`); the night has a light tint for the chosen one. The accent, the text roles, the stars and the menu's light are those of the night. Exam mode looks the same in every theme: it copies the test software.

**The choice in Settings** (`components/settings/ThemePicker.jsx`) is one group of native radios in four parts (the living sky, light, dark, painted), so the arrow keys run through all of it. Each card has a small drawing of the theme and its name; the chosen one also has its radio filled, its name in bold and an edge. The columns follow the width and the text size, down to one. A hint asks for a city when there is none. With forced colours the drawings keep their own.

The provider sets `data-sky-phase` and `data-sky-weather` on `<html>` and toggles `.dark` (at night and in the dark themes); the `--sky-*` variables follow from the tokens. It asks for the sky once per local date and city, keeps the body in `localStorage` (`sky-body`, as `{ key: "<local date>|<city>", data }`) and checks the clock every 10 minutes. Until today's body has arrived, the last one stands in for its sun alone: the phase its own day had at this hour, without its weather, if it is at most 14 days old and for the learner's city. Without one the sun times are 07:00 and 19:00.

**The painted themes.** Mountains and Japanese garden stand on a picture, one by day and one by night. The page wears `<id>-day` or `<id>-night` as its phase, with `clear` as the weather; the night sets `.dark`.

- **Day or night** follows the living sky (only its `night` is night), or stays on one of the two: a second choice in Settings, kept on the device as `scene-time` (`auto`, `day`, `night`). The two change in 300 ms, by the clock as well, because the words change at once.
- **The pictures** are painted by `scripts/scenes` (`paint.html` draws, `paint.mjs` saves and measures; `npm run scenes`). Each is a WebP file of its own of at most 350 KB, a wide and a tall one for each time. Only the one on the screen is requested, and the living sky requests none.
- **The soft version** of each picture, 64 by 40 pixels and blurred, is in the CSS (`--scene-soft-<id>-<time>`). It is the first paint, stays if the picture does not load, and is all that an exercise or an exam shows: `Surface` writes `data-page-focus` on `<html>`, and the big picture is hidden, and so not requested, unless that is `false`.
- **Readable by paint.** Every cell of 8 by 8 pixels stays within a range of light, so no veil lies over the picture. `src/design/scenes.data.json` holds the measured spots (the darkest, the lightest, the reddest, the greenest and the bluest), and the contrast gate checks the text on them.
- **The look** is that of the mode. `sky.scenes` in `tokens.json` names only what differs: more solid glass and sheets, a plain menu label, calmer glass on the menu and on the buttons on the sky (`menuSaturate`, 130 % by day) and a few stronger colours. The build stops at a name it does not know.
- **The halo.** Words straight on a picture have a soft halo in the colour of the mode (`sky.sceneHalo`). It is inherited from `#root` and ends at glass, sheets and every element with a `bg-` class. The contrast gate does not count it.

To add one:

1. **Paint it** by day and by night in `scripts/scenes/paint.html`, add its id to `SCENES` in `paint.mjs` and run `npm run scenes -- <id>`. A picture out of its limits is not saved.
2. **Its two names,** in `settings.sky.themes` in both locale files.
3. **Its colours,** under `sky.scenes` in `tokens.json`; then `npm run tokens`.
4. **Its id** in the first-paint script of `index.html` (with the value 2), and the script's new hash in `nginx/security-headers-spa.conf`.

The tests check the rest and name what is missing. After painting a picture again, run `npm run tokens` too: its soft version is part of `tokens.css`.

**The live phase.** The theme pins only the look. Besides `phase` (pinned by every theme but `sky`), the provider gives `livePhase`, the phase of the real clock and sky before the pin. Whatever follows the time of day reads `livePhase`: Today's greeting says "Good evening" at 23:00 under Day or Garden and "Good afternoon" at 13:00 under Night or Black.

**The pre-paint script and first paint.** The inline script in `frontend/index.html` runs before the bundle. When a learner is signed in on the device (an access token is stored) and `sky-body` holds a body for today's local date, it computes the phase and the weather from that body, whatever the city in its key; of a body from the last 14 days it takes the sun alone, as above; otherwise it uses the browser clock with the engine's 07:00 and 19:00 fallback and `clear`. The stored theme then pins the phase or takes its place. It sets `data-sky-phase`, `data-sky-weather` and `.dark`, so the first frame already has the right sky. Until React has drawn the backdrop, the body has the colour of the sky's field, with the soft picture of a painted theme (`body:has(> #root:empty)` in `index.css`), so a reload never shows another colour first. `applyInitialSky` (called in `main.jsx` before React renders) makes the same choice, and the provider keeps the cached body while the learner is still loading (the user object is null until `/users/me/` answers). Once the learner is loaded, only a body for their city counts, and another city is fetched; a signed-out visitor never gets the cached body. So a reload does not switch from the fallback to the city's phase. Keep the script, `withTheme` and `withBody` in `SkyContext.jsx` and `lib/sky.js` in step: a test runs the script beside `skyFor` over several bodies and times.

### The backdrop

`components/sky/SkyBackdrop.jsx` draws a fixed layer behind the app (`-z-10`, `aria-hidden`): a field colour, a soft glow near the top and the ground as a soft hill (one very wide ellipse centred on the bottom edge, strongly blurred, so it has no visible edge), plus six fixed stars at night and in the dark themes. A painted theme has its soft picture and its big one instead of these; the big one appears in 300 ms once it has loaded, and at once when it was shown before. When the sky or the theme changes, the old colours stay on a second layer that fades out (one CSS transition, no loop): over three seconds when the living sky moves on, in 300 ms when the learner chose another theme or a painted theme changes between day and night, because the text wears the new colours at once and must not wait on the old sky. Under reduced motion the change is immediate. There is no fade on the first paint. A change during a fade starts a new one from the mix that is on the screen, so an older sky never comes back in full.

### Sky tokens

All in `tokens.json` (the `sky` group), generated into `tokens.css`.

| Group | Content |
|---|---|
| `sky.phases` | Per phase: `field`, `glow`, `ground`, `glowOpacity` and `mode` (`light`, or `dark` for night). |
| `sky.themes` | The themes of one colour: the same four values and `mode`; a dark one adds its own surfaces (see [The themes](#the-themes)). |
| `sky.scenes` | The painted themes, by day and by night: the four values, `mode` and what differs from that mode (`scenesUsage` says what it may name). |
| `sky.sceneHalo` | The halo of the words straight on a picture, for light and dark. |
| `sky.weather` | Per group (`cloudy`, `rain`, `snow`, `fog`, `storm`): a colour and an amount mixed into the phase colours, one pair for light and one for dark. `clear` is the phase colours untouched. 5 phases times 6 groups gives 30 skies. |
| `sky.glass` | The glass layer, per mode: `fill`, `alpha` (at most 0.65), `edge`, `blur` (22 px) and `limit`, for the two pills at the top of the page alone (see "The bars over the page"). |
| `sky.sheet` | The denser reading fill, per mode, `alpha` 0.88. |
| `sky.menu` | The glass menu's two looks, per mode: the fill (`fill`, `alphaTop` to `alphaBottom`), `blur`, `saturate`, `edge`, `shadow`, `rim`, the chosen place's `indicator` and `indicatorShadow`, the `hover` tint, `label`, `labelOn`, `labelShadow`, the night `dot`, the `limit` of the bars (see "The bars over the page") and the `solid` fallback. The build turns them into the `--menu-*` variables. |

`scripts/tokens/sky-colours.mjs` computes the shipped colours of every sky; the token build and the UI kit share it.

### Glass utilities and their fallbacks

Defined as `@utility` rules in `frontend/src/index.css`:

| Utility | Use |
|---|---|
| `glass` | A panel: translucent fill (`--glass-fill`), a 22 px blur with saturation, a 1 px edge (`--glass-edge`), an inner top highlight and a soft shadow. The radius is the component's. |
| `glass-sheet` | The same with the denser `--sheet-fill`, for reading surfaces. `Dialog` and `Drawer` panels use it. |
| `glass-control` | A lighter fill and a fully rounded shape, for buttons and chips. |
| `glass-menu` | The glass menu only, in its own glass so it stands apart from the panels (see "The menu's two looks"). `menu-indicator` is its sliding light. |
| `page-sheet` | The sheet behind pages not yet redesigned (next section). |

**Fallbacks.** Where `backdrop-filter` is missing (`@supports not`), and when the learner asks the system to reduce transparency (`prefers-reduced-transparency: reduce`), `glass`, `glass-sheet` and `glass-control` become the solid `card` colour with no blur, `glass-menu` its look's `solid` colour (`--menu-solid`), and `page-sheet` the solid `card` colour. The rules sit after the utilities, so they win.

### The page sheet and why it has no blur

`Surface` puts every page that is not on the sky on one large `page-sheet` with the `rounded-panel` radius: the near-solid sheet fill and the glass edge. It has **no `backdrop-filter`, no overflow clip, no z-index, no isolation, no transform, no filter, no `contain` and no `will-change`**. Any of these would make the sheet the containing block of the pages' `position: fixed` overlays (confirms, drawers, toasts) or a stacking context, which traps them under the glass menu. `Dialog` and `Drawer` panels are portaled, so they keep `glass-sheet`. The shell's scroll area runs to the bottom of the screen, behind the menu (Ruling 14): its content ends with `--menu-clearance` (5.5 rem plus the safe area) of bottom padding, which is also the scroll area's bottom scroll padding, and pointer-events-none fade strips soften its top and bottom edges (§3.6). A page-local fixed bottom bar sits at `bottom: var(--menu-clearance)`.

Which pages sit on the sky and which on the sheet is declared by each page at its route with `<Surface>` (see [Page patterns](#page-patterns)); a route that declares nothing keeps the page sheet. The old path lists (`REDESIGNED`, `onGlassSheet`) are gone.

### Shape and type

**Radius scale** (`tokens.json`, `radius`): `sm` 8 px (small controls, pills), `md` 12 px (buttons, inputs, feedback panels), `lg` 16 px (cards), `xl` 20 px (large cards), `2xl` 24 px (big surfaces), `3xl` 28 px (biggest surfaces), `panel` 28 px (page panels and glass panels; `rounded-panel`) and `full` (round buttons, the menu, chips). A unit test checks that the scale is ordered.

**Onest.** One typeface for the whole app: the `sans`, `display` and `editorial` font tokens are all Onest, loaded from Google Fonts in `index.html` (weights 400 to 700), with the system sans stack as fallback. JetBrains Mono stays for code. Instrument Serif and Inter are gone, so the heading utilities are sans.

### The contrast rule over every sky

The gate is in `scripts/tokens/contrast.test.mjs`. It builds every sky as shipped: 30 skies, and for each the field, the ground and the glow as drawn (the glow colour at its opacity over the field), so 90 backgrounds. The seven themes add 21, each with the surfaces of its own theme, and the painted themes 72: for each of their four looks the same three and 15 measured spots (five each of the wide, the tall and the soft picture). That makes 183 in all. For both the glass layer and the sheet layer it composites the layer's fill at its alpha over each background, then checks every text pair in `contrastPairs` that sits on `canvas`, `card` or `sheet` (4.5:1 for text, 3:1 for borders), in the mode of that sky (light for every phase except night) or in the colours of that theme. The pairs on solid colours, the ramp pairs, the menu, the chat bubble, the newsprint and the solid stand-ins are checked in every theme too. It also checks that dark fields are dark and that glass alpha stays at 0.65 or less, so glass stays see-through. A token change that fails on any sky fails `npm run test:unit`.

**Text straight on the sky (Ruling 16).** Text that sits on the raw sky, not on glass or a sheet (Today's date, the line under the greeting, the weather line, the review line and the TCF report link), uses only the roles in `tokens.json` `skyTextPairs`: `fg` for every line, secondary ones included, and `link-sky` for links and text actions. `fg-2`, `fg-3`, `accent` and `accent-strong` fail at night inside the glow (`fg-2` 3.79:1, `accent-strong` 3.95:1) and are not used there. The gate checks each `skyTextPairs` role against all 183 backgrounds at 4.5:1; Today's tests keep its header to those roles. In code, `SKY_LINK` (`hooks/useStartReview.js`) is the on-sky link class.

### The shell

The sidebar and the phone menu are gone. `components/shell/` holds the new shell:

- **GlassMenu**: a `glass-menu` navigation bar fixed at the bottom centre by default, five places (Today, Practice, Read, Ask, You) with drawn icons. On phones the icon sits over the label (a short label below 400 px); from `md` the icon sits beside it. The current place has `aria-current="page"` and the menu's light under it (below). The link's name is the full label. Its focus ring is `GLASS_FOCUS`. The learner can move it (below).

#### Where the menu sits

Settings, Appearance, has a "Menu position" row: Bottom (the default), Top or Left. The choice is saved with the account as `preferences.menu_position` (`bottom`, `top` or `left`; the API refuses any other value). It applies at once, before the save returns, and goes back if the save fails. The save sends only `menu_position`, and the Learning and Games save only the keys that form owns; the server merges preferences key by key, so a stale Settings tab never overwrites a newer `today_widgets` (or the reverse).

- **Only from `lg` (64 rem).** Below it the menu stays at the bottom whatever is saved: a phone keeps it within thumb reach. `lg` is the width where Settings and Today already put a column beside the page. It is also the narrowest width where Top fits: at 1024 px the French bar is about 590 px wide and clears the wordmark and the search button by about 45 px each side. At `md` (768 px) it would cover the wordmark.
- **Top.** The same bar sits in the header row, centred between the wordmark pill and the search button, its middle on the header's middle. Icons sit beside full labels. `--header-clearance` grows from 3.5 rem to 4.25 rem, so the page starts below the bar. The bottom keeps only the safe area.
- **Left.** The whole left side is the menu: a panel that closes to a strip of icons ([below](#the-left-side)). It holds the wordmark and the language, so the header keeps only the search button. The scroll area keeps `--menu-clearance-left` free as left padding, so sticky side columns (the Settings list, the chats) start right of it. The bottom keeps only the safe area.
- **One switch.** `hooks/useMenuPosition.js` sets `data-menu="top"` or `data-menu="left"` on `<html>` only when the choice applies; no attribute is the bottom. In `index.css` the three variables follow it: `--menu-clearance`, `--header-clearance` and `--menu-clearance-left`. Every page, bar and toast that reads them moves with it. The bottom fade strip shows only with the bar at the bottom.
- **Focus.** `:root[data-chrome="focus"]` comes after the position rules, so a focus page hides the menu and zeroes its room in every position.
- **First paint.** The choice is also kept in localStorage (`menu-position`). A second inline script in `index.html` sets the attribute before the bundle runs, for a signed-in learner on a wide screen, and with it `data-menu-side` for an open left menu. When the account loads, its value wins; an account with none is at the bottom.
- **Toasts** stay bottom right in every position.
- **Tab order follows what is seen.** At the bottom the menu comes after the page, as before. At the top it is in the header, between the wordmark and the search. On the left it comes first, before the search and the page.
- **No session, no attribute.** Logout and a failed session load take `data-menu` and `data-menu-side` off `<html>`, so the sign-in page keeps no room for a menu.

#### The left side

`SideMenu` (`components/shell/SideMenu.jsx`), the panel beside it (`components/shell/SidePanel.jsx`), their state in `hooks/useSideMenu.js`, their measures and moves in `index.css` (`.side-menu`, `.side-panel`). One landmark: a `<nav>` without a look or a box of its own holds the two side by side, both in the `glass-menu` glass. The panel is never inside the menu, or its glass would see no page behind it.

- **Open.** 16.5 rem wide over the full height, 0.875 rem from the edges. From the top: the wordmark with the language and the button that closes; Search a word, which opens the same search as the round button; the five places; at the bottom, the Clear glass switch. Today is a link. Practice, Read, Ask and You are buttons that open their pages in the panel beside the menu.
- **Closed.** A strip of 4.5 rem: L, the search, the five icons, the button that opens. Its icons open the same panel; while a panel is open no icon shows its name. An icon's name appears beside it on hover and on keyboard focus; Escape sends it away, and so does scrolling the strip (the name of the icon in focus goes along with it). It is measured only when the menu stands still, so after a closing it appears at the end of the move.
- **The panel.** 20.5 rem wide, 0.875 rem beside the menu, open or closed. It is as high as its rows, at most down to the menu's lower edge, where its list scrolls. It holds the place's name, how many pages it has, each page with its icon and a few words (`hintKey` in `places.js`), and last the overview, the place's own page. `hubPagesForUser` takes the pages from the one list of `places.js`, with the filter and the order of the place's own page and without its actions. It lies over the page, so 62% (light) or 78% (dark) of `--menu-solid` stands behind its glass (`--menu-panel-backing`). It opens with the marked page in sight; after that the list is the learner's. It fades and slides in over 0.2 s, and goes at once.
- **What closes the panel.** Choosing a page, the same place again, Escape, a click beside it, the focus going to the page, another page (Back too; Forward does not bring it again), the window going past 80 rem either way, and a page in focus. Another place changes what is in it.
- **The page behind.** While a panel is open one layer (`page-behind`) over the whole page, the sky and the header too, puts it out of focus: a 7 px blur and a light tint of the page's own (`--page-behind`). Only the menu and the panel stay sharp. The layer takes the click beside them, so nothing on the page is pressed. Never a filter on the page itself: it would catch the pages' fixed overlays.
- **By keyboard.** The place's button has `aria-expanded`, and `aria-controls` while its panel is there. Tab goes from the place into its panel and on to the next place, and Shift+Tab the same way back, though in the document the panel comes after the menu. Ctrl+Tab and Cmd+Tab stay the browser's. Escape closes one thing at a time: the panel, then a menu that lies over the page. The focus goes back to the place.
- **What is marked.** `aria-current="page"` is on the page one is on, in the panel or on the place itself. A deeper page (`/news/3`) marks its listed page and its place with `aria-current="true"`. The white light (`.side-light`) lies in the row of the place whose panel is open, else of the place one is in; text and icon on it take `--menu-light-label`. The page has `--item-chosen` in the panel, with no hover fill and no tint on its icon's tile; the rest take the menu's own `--menu-hover`.
- **From 80 rem beside the page.** `data-menu-side="open"` on `<html>` gives the page the open panel's room (18.5 rem) instead of the strip's (6.25 rem). The device remembers open or closed (localStorage `menu-side`); it starts open.
- **Between 64 and 80 rem over the page.** The page keeps the strip's room. The menu starts closed, and what is done here is not remembered: Forward to the page, or a wide window and back, finds it closed. It is not a dialog: it closes after a choice, on Escape, on a click beside it (the same layer, clear without a panel, takes the click) and when the focus leaves it, so what has the focus is never under it. Behind the glass lies 82% of `--menu-solid`, so the page's words do not read through.
- **The move.** `--menu-move`, 0.25 s, moves the panel's width and the page's left padding on one clock. It runs only while `data-menu-moving` is on `<html>`, which `useSideMenu` sets for an opening or a closing. So nothing glides on a load, a resize or a page in focus (an exercise chosen from the menu ends the move). The icons never move sideways and the texts keep their open width, so nothing wraps anew on the way. Reduced motion makes it immediate.
- **The focus** never falls out: what the strip hides is `inert`, and a focus that was there goes to the other button. A panel that goes with the focus in it (Back) gives it to its place. A focus elsewhere is left alone.
- **Clear glass.** The switch at the end of the open menu and the one in Settings, Appearance are one choice: less frost, so more of the background shines through. `hooks/useMenuGlass.js` keeps it on the device (localStorage `menu-glass`) and sets `data-menu-glass="clear"` on `<html>`, where `tokens.css` swaps `--menu-fill-left`, the fill of the left menu and its panel, and `--menu-blur` (`sky.menu.*.clear` in `tokens.json`). It is off to begin with. The bar at the bottom and at the top takes only the thinner blur and keeps its frosted fill: the page scrolls on behind it, and dark content there would swallow the labels on a thinner one. The panel keeps its backing.
- **Without blur or with reduced transparency** the menu and the panel are solid, clear or not, and of the layer over the page only the tint is left. Reduced motion: no slide, no fade.
- **Low windows and large text.** The list scrolls between the search and the bottom row, with soft ends. After every step to another page it brings the current one into sight if it is not, but not under the learner's pointer or keyboard focus. Every measure is in rem, and names wrap.

#### The menu's two looks

The menu has its own glass, not the panels' `glass`, so it never melts into the page. It has two looks, and **the rule is the one that picks the text colour on the sky**: the `.dark` class on `<html>` (SkyContext), which is on for the night phase only, whatever the weather (the theme `night` pins the night, `day` pins the day). The `--menu-*` variables sit in the `:root` and `.dark` blocks of `tokens.css`, beside the text roles, so the menu never disagrees with the text around it.

- **Light skies (dawn, morning, day, evening): liquid glass.** A clear lens rather than frosted glass: a faintly cool fill (`#DCE8F7`, 0.42 at the top to 0.22 at the foot), a 14 px blur with 220% saturation, a bright inset top highlight, a gradient rim that catches the light (`::before`, its middle cut away by a mask), a cool 1 px outer hairline (`rgba(60, 90, 140, 0.14)`) that parts it from the near-white fade at the bottom of the screen, and a lifted shadow. The chosen place is a bubble of light (a radial white gradient with an inset highlight and a small shadow). Labels `#22324A`, the chosen and hovered ones `#14181F`, with a faint white text shadow.
- **The dark sky (night): smoked dock.** Dark tinted glass (`rgba(6, 10, 22, 0.72)`, a 24 px blur with 150% saturation), a fine light edge and an inset highlight, no rim. The chosen place is a soft white pill (0.14) with a small `#9DB0FF` dot under it. Labels `#AEB8CF`, the chosen and hovered ones white.

**The sliding light.** One element (`menu-indicator`, `data-menu-indicator`) sits under the chosen place. GlassMenu measures the chosen link before paint and again on a window resize, a font load and a change in a link's size; when the route moves to another place the light slides there (0.35 s, `cubic-bezier(0.3, 0.7, 0.2, 1)`), and only then. Under `prefers-reduced-motion` it moves without sliding. A route that belongs to no place (the dictionary) has no light. In the left menu the light lies inside the place's own row, so it follows the row by itself when the menu changes width; it is a plain white light there, without a dot ([the left side](#the-left-side)).

**Contrast.** `contrast.test.mjs` gates the menu's labels (icon and words, the phone's short label included) over all 90 sky backgrounds in the look of that sky's mode, at 4.5:1: the label on the fill at both ends of its gradient, the chosen label on the light at its faintest, the hovered label on the hover tint, and all three on the `solid` fallback. In the left menu the labels are gated on Clear glass too, on the panel's backing over pure black and pure white (its marked row and its icons too, the icons at 3:1), over every sky with the layer's tint on it, and on the white light. The night dot is a mark, at 3:1. If a label fails over a bright sky, darken the label, not the glass.

**The bars over the page.** The menu at the bottom and at the top, and the two pills at the top of the page (the wordmark, the search button), lie over whatever scrolls by. `shell/BarGlass.jsx` keeps them readable: from the back, the blurred page (`.bar-blur`), a limit (`.bar-limit`), then the bar with its fill and labels. The limit is one colour laid on the blurred page with `mix-blend-mode`: `lighten` by day, so that nothing under the labels is darker than it, `darken` at night, so that nothing is lighter. It works channel by channel and only on what passes it, so the living sky and the one-colour themes look as they did (the yellow heart of a clear dawn loses a trace); a painted day has a limit in its own colours (`menuLimit`). A stronger fill or a brightness filter would reach the same contrast, but both make every sky paler.

`contrast.test.mjs` gates it over any content: black, white, the fills of the app, the swatches of the dark themes, every measured spot of the pictures and the whole colour cube, at 4.5:1 for the labels and 3:1 for the dot, and gates how little a sky and a picture may change. A blend reaches only what is in its own stacking context, so a bar and every box around it has no z-index, no transform, no filter and no `position: fixed`; the layers take `--bar-layer` as their z-index (`Layout.test.jsx` checks it). Without blur, and with reduced transparency, both layers are gone and the bar is solid.
- **Places** (`places.js`): `PLACES`, `placeFor(pathname)` (which place a URL belongs to, so deep pages such as `/news/3` or `/lesson/4` mark their place; the dictionary belongs to none) and `HUB_ITEMS`.
- **Hubs** (`pages/hubs/`, `HubPage`, `HubTile`): `/practice`, `/read`, `/ask` and `/you` are pages of tiles, each with an icon, a label and one line. `hubItemsFor` filters by language (the TCF report for learners of French with a TCF target) and orders by mode (exam practice leads the Practice hub in exam mode and closes it otherwise). The You hub holds Progress, the TCF report, mistakes, notes, Settings and Log out.
- **DictionarySearch**: a glass search button at the top right of every page. It opens a dialog that looks a word up in place and links to the full dictionary at `/dictionary`. Escape closes it and focus returns to the button.
- The index `/` leads to the learner's landing page by mode: `/today` (general and exam) or `/assistant` (agentic). `/dashboard` redirects to `/today`.

### Today and Progress

**Today** (`/today`) is the home page for every learner, on the sky. A greeting follows the day: "Good morning" before noon ("Welcome back" once the session is started), then "Good afternoon", and "Good evening" at the evening and night phases of the live sky (`livePhase`: the real clock and the city's sun times, never the look pinned by "Always day" or "Always night"); the learner's first name follows when it is known, and one line with the most useful fact of the day (`lib/dashboardLine.js`). The date and a quiet "Customize" stand above it. The header and the path sit straight on the sky, so their text uses the on-sky roles only (`fg`, `link-sky`).

For a learner of French the board (`components/today/dashboard/Board.jsx`) follows, in the learner's order, the session right after the path:

- **The path** (`Path`, `lib/pathLayout.js`): one large line across the sky, in no box. Weeks with practice are solid blue, weeks without thin and white, what is to come is dotted (days instead of weeks in the first two months). A filled circle is a level the exam tests confirmed; the level the learner gave and the goal are open circles. Labels are placed so that none meets another, a mark or the edge. A level too close to another mark moves to the nearest free place, in the order of time, and its label keeps its date; the other moments stand at their date or are left out of the drawing, before any level is, and stay in the list a screen reader hears. Below 640 px only the levels are drawn; under 280 px (a phone with its text twice as large) the marks stand alone and the labels follow under them. When the level the learner gave is the goal or above it, the goal says it is to confirm.
- **Today's session** (`SessionCard`): the brightest glass and the page's one filled button, with the minutes of the day in a ring (an estimate, read out as "about"), the parts of the session with what is done, and, when all is done, the result and one thing to do next.
- **The compass** (`Compass`, `lib/compassLayout.js`): the share of right answers in practice for five skills over 30 days. No target ring. A skill without enough answers is "to discover"; under three known skills it shows single rays, not a shape. Each skill says on how many answers it rests, and is a link only where practising makes its value grow: dictation, grammar, and the daily session while its part for reading, writing or speaking is open. Exam practice does not count here, so nothing on the card leads to it. Under 236 px the skills stand under the drawing.
- **The days** (`Days`): a square a day, darker with more practice, today outlined; rows of weeks up to five weeks, then columns up to twelve. One tab stop, arrows between the squares, the day written out on hover, touch and focus. A run that has ended shows only the best run, never a zero.
- **The small cards**: the word or trap of the day (`DailyPickWidget`), the TCF in one sentence in the report's words (`TcfCard`), the flashcards of the day and the practice points due (`FlashcardsCard`: "12 to review, 5 new" with the minutes, then "Done for today"; left out on a day without either), and the quick question (`QuickAskWidget`, hidden by default except in agentic mode; the learner's text travels only in `location.state.prompt`).

Cards share their rows by weight (`lib/boardRows.js`), so any choice of cards fills the page. Learners hide and move them in `CustomizeDrawer` (`ui/Drawer`, right on `md` and up, bottom on phones); the session cannot be hidden. A card whose data failed says "Not available right now." with Retry, and is never drawn as a first day. When all of it failed, or the path (which has no card), one message above the cards says so with Retry; after a Retry that works, focus goes to the page's title. Retry in a card keeps the focus in that card, and a Retry that fails again returns it to the message. While the page loads, the greeting's line, the path and the ring keep their room, and widths are measured before the first paint, so nothing moves (layout shift under 0.01 on a phone and a laptop). The drawings have their own colours (`--draw-*`, `--day-*` in `index.css`), chosen for day and for night. They play once a day (`playOnce("dashboard", date)`), about a second; after a session only what changed moves; with reduced motion nothing moves.

**Today's session** (`/today/session`, `pages/TodaySession.jsx`) is a page of its own. **The slim rail** (`TodayRail`, an `aside`) holds only `PlanPanel` (progress bar, `aria-current="step"`, and jump links scrolling to and focusing each section) and `FocusPanel` ("Practising today" interactive target chips opening an inline detail card with build-time reason and mastery on two separate lines with no separator, quick links to grammar guide, dictionary or assistant, Escape returning focus to the chip; `data-rail-extra` excluded from sticky fit and bounded to `--rail-room` only when an open card overflows it). **The session**, as glass panels: on narrow screens (`< lg`), `MobilePlanBar` (`lg:hidden`) sits directly above the session, followed by the first-visit interests strip, article, weather, questions (`PracticeList`), examples, Write and Speak, and "How this was made". From `lg`, CSS Grid places `TodayRail` on the left (300 to 340 px, sticky when it fits) and the session on the right.

A learner of English has no session yet: their first page is the greeting, a line and the home panels (streak, the flashcards of the day, word of the day) in a grid.

**The Dashboard is retired.** The `Dashboard` page and the `TodayWidget` are gone. Its stats moved to **Progress** (`/progress`): the header, the exam countdown and the recent activity (`components/progress/`). The skills dial was removed on purpose: it showed invented figures, not the learner's.

**Progress is a Library page on the sky** (`<Surface sky>`, `LIBRARY_PAGE`): a `LibraryHeader` (eyebrow You, the notebook's name and the French margin date as its line), then one column of glass. The overview (the header numbers, the exam countdown and the recent activity) is one glass panel; the level, the experience and the streak are three `StatCard`s with a `detail` each, side by side from `sm` and of one height; the marks, the ranking and the recent XP are each a `YouPanel`; the line to the mistake journal is a glass line with its "à revoir" note in red pen. The marks, the ruled lists and the red-pen notes are the Cahier pieces, now drawn on glass. The level is still derived from `next_level`, never from the stored `level`.

### Pages not yet redesigned

They keep their layout on the page sheet; their Cahier pieces and Paper components pick up the new fills and radii through the tokens. They move to the sky look page group by page group.

## 1. Purpose & scope

**In scope:**

- Visual tokens: colour, type, radius, spacing, motion.
- Theming: light/dark, and how the audience modes relate to it.
- The React component library in `frontend/src/components/ui/`.
- The app shell (`Layout`).
- The Cahier kit: the sheet, the label, marks, the ruled list, the cover and the icon set.
- Accessibility rules for visual design.

**Out of scope:**

- Page layouts and information architecture, except shared patterns.
- Copywriting and translation (see [Internationalization](../wiki/Internationalization.md)).

## 2. Requirements

### 2.1 Current state

| ID | Requirement |
|---|---|
| DS-1 | There is one token source, `frontend/src/design/tokens.json`. `npm run tokens` generates `frontend/src/design/tokens.css` (Tailwind 4 `@theme` ramps, fonts and type sizes, the `--pp-*` role variables, the serif heading utilities) and `frontend/design/paper.tokens.json` (the input of the design-system page). Generated files are never edited by hand; CI runs `npm run tokens -- --check`. |
| DS-2 | Tailwind 4 is configured in CSS, not in `tailwind.config.js` (which no longer exists). `frontend/src/index.css` imports the tokens, declares the animation and shadow tokens, and holds the legacy component classes and the base layer (§3.7). |
| DS-3 | Night sets `html.dark` (the sky look has no separate dark theme). It is applied before first paint by an inline script in `index.html` and kept by `SkyContext`, which replaced `ThemeContext`. Role utilities (`bg-canvas`, `text-fg`, ...) flip through the `--pp-*` variables, so they need no `dark:` variant. |
| DS-4 | There is one palette for every audience mode (general, exam, agentic). Modes change content (navigation, landing page), never colours. `ModeContext` still sets `html[data-mode]`; the `--mode-*` variables and `.mode-*` classes remain only so old markup keeps working and are flat Paper colours (§3.7). |
| DS-5 | Shared primitives live in `frontend/src/components/ui/` and are exported from `components/ui/index.js` (except `ComingSoonBadge` and `LearningLanguageFlag`, which are imported directly from their files). |
| DS-6 | All interactive controls show the focus ring: 2 px `accent`, 2 px offset (Button, IconButton, Input, Select, Textarea, Switch and Tabs use `ring-offset-canvas` even on cards and dialogs, a known cosmetic gap; the Dialog and Drawer close buttons, the toast dismiss button and the shell's theme switch use `ring-offset-card`; Checkbox and `AudioPlayButton` use an outline instead of a ring). Inside clipped scroll containers the ring is drawn inset. |
| DS-7 | `prefers-reduced-motion: reduce` is honoured globally by an unlayered rule at the end of `index.css`: animation and transition durations drop to 0.01 ms and iteration counts to 1. Components also add `motion-reduce:` utilities. |
| DS-8 | A UI kit board (`npm run kit`, port 5180) shows the sky tokens, every `ui/` component and screens in frames, with a fake API. It is a separate build and never part of the app (§3.9). |
| DS-9 | Cahier adds four colour roles (`sheet`, `pen`, `margin`, `pencil`) in `tokens.json`, like any other role. Red (`pen`) is the teacher's pen only (§3.10.1). The `rule` and `rule-soft` roles were removed with the ruling on 30 November 2026. |
| DS-10 | The app has its own icon set, 38 pen-line icons in `frontend/src/components/icons/`, drawn to one rule that unit tests check (§3.10.7). Nothing in `frontend/src` imports `lucide-react` and it is not a dependency. |
| DS-11 | A page becomes a sheet by having its route declared with a plain `<Surface>` in `frontend/src/App.jsx` and rendering a `Sheet`. No route is a sheet today: the former sheets (`/progress`, `/topics/:id`, `/lesson/:id`, `/dictionary`, `/grammar/library` and `/grammar/topics/:slug`) and `/news/:id`, `/grammar`, `/topics`, `/news` and `/discover` are pattern pages on the sky (see Page patterns; News keeps its newsprint front page and Discover its postcards, §3.10.12), and `/today/review` is an Exercise page on the sky. No route uses the column group or `ColumnPage` any more (both are gone since Practice 2 moved the mini-games and exam prep onto their patterns), so the sheet surface (a plain `Surface`) has no page. |
| DS-12 | Sign-in and registration were the notebook's cover (`Cover`, §3.10.8); they are on the sky now, one Settings group each (see "Pages outside the shell" under Page patterns). |

### 2.2 Status of the Phase-0 targets

| ID | Target (short) | Status | What exists, or what remains |
|---|---|---|---|
| T-1 | Colours as role tokens that Tailwind maps to | **Delivered** | 23 semantic roles in `tokens.json` (`canvas`, `card`, `line`, `fg`, `accent`, `ok`, `err`, `warn`, ..., and the five Cahier roles). Names differ from the original proposal (`canvas` not `bg`, `fg-2`/`fg-3` not `fg-muted`/`fg-subtle`). Old palette names are aliased onto the new ramps (§3.2), so unmigrated pages still render in Paper colours. |
| T-2 | Role tokens per theme and per mode | **Superseded** | Per theme: delivered (light and dark values for every role). Per mode: replaced by the decision "one palette for every mode; modes change content, not colours", so no per-mode tinting exists or is planned. |
| T-3 | One type scale of about 7 steps; lint against `text-[Npx]` | **Partly delivered** | The scale exists (§3.3) and the shell and `ui/` components use it exclusively. Page code still contains arbitrary `text-[Npx]` sizes, and no lint rule forbids them. Remains: the page redesign, then the lint rule. |
| T-4 | 3-step radius scale driven by `--mode-radius`; 3-level elevation scale; spacing rhythm | **Partly delivered, partly superseded** | Radius (10/12/16/full) and the 4 px spacing scale are in `tokens.json` (§3.4). `--mode-radius` is superseded (no per-mode shape; the variable stays at `1rem`, unused). The 3-level elevation scale is superseded: depth comes from borders, with one soft overlay shadow (§3.4). Per-component spacing is documented only through the components themselves. |
| T-5 | Motion tokens; all animation honours reduced motion; no decorative infinite animation in working areas | **Partly delivered** | Motion is 150 ms (controls) and 200 ms (bars, colour), `ease-out`; the global reduced-motion rule and `motion-reduce:` utilities are in place; the library has no bounce, shake or confetti. The old keyframes (`pulse-glow`, `flame`, `spin-slow`, ...) still exist for page code, so decorative loops remain on some pages until the redesign. |
| T-6 | WCAG AA contrast in both themes and all modes | **Delivered** (for tokens) | `tokens.json` lists 30 `contrastPairs` (including `pen`, `fg`, `fg-2`, `fg-3`, `accent` and `accent-strong` on `sheet`, and `pen` on `card`) and 14 `rampContrastPairs`; `scripts/tokens/contrast.test.mjs` fails the unit tests when one drops below its minimum (4.5:1 text, 3:1 input borders). The sweep counts axe `color-contrast` violations per page. Page-level hard-coded colours are checked only by the sweep (§8). |
| T-7 | Primitive library | **Partly delivered** | Delivered: `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `Field`, `Card`, `Dialog`, `Drawer`, `Tabs`, toast (`ToastContext`), `Badge`, `Skeleton*`, `EmptyState`, `ProgressBar`, `SegmentedProgress`, `FeedbackPanel`, `PageHeader`. Not built: `Link`, `Stepper`, `Popover`/`Menu`, `Tooltip`, `ErrorState`, `ProgressRing`, `Kbd`, `Eyebrow` (the `.kbd` and `.eyebrow-primary` CSS classes cover the last two), and toast action/undo. |
| T-8 | Dialog and Drawer trap focus, close on Escape and backdrop, restore focus, `aria-modal`, lock scroll | **Delivered** (components) | Both are built on Radix Dialog with focus restore for controlled use (`overlay.js`) and are tested. Settings, the note editor's delete confirmation and the dictionary search use `Dialog`. Overlays with a look of their own are built on Radix Dialog directly, with the helpers of `overlay.js`: the note editor's AI answer (`AIResultModal`), the first questions (`OnboardingModal`, which only its answers close), the drawers of the Assistant and of an agent's run (`pages/assistant/Drawers.jsx`) and the Assistant's memory popover. |
| T-9 | One icon set; emoji only for content | **Partly delivered** | The app's own icon set (`components/icons/`, §3.10.7) replaced `lucide-react`, which is gone from the dependencies. The shell, the phone menu, the `ui/` components, the toast and the mode configuration use it; decorative icons are `aria-hidden`. Progress, sign-in and registration have no emoji. Other pages still use emoji and inline SVG icons until their family's project (§3.10.9). |
| T-10 | Shared patterns (page header, game shell, chat bubble, editor split, settings section) | **Open** | Only `PageHeader` and `TriumphHero` exist. The rest waits for the page redesign. |
| T-11 | Layouts tolerate strings about 30 % longer | **Open** | No explicit work or check. The sweep's horizontal-overflow count catches the worst cases only at 390 px width in English. |
| T-12 | Component catalogue (Storybook or Ladle), with visual regression | **Superseded** | Replaced first by a dev-only gallery route and now by the UI kit board (§3.9; no Storybook or Ladle), kept out of production builds by `npm run check:build`. Visual regression is Playwright snapshots of `/login` and `/register` (regenerated on purpose for the notebook cover) plus the manual screenshot sweep (`npm run sweep`); the gallery itself is not snapshotted. |
| T-13 | Lint against hex literals and off-token palette classes | **Open** | No such lint rule. The aliases (§3.2) make off-token palette classes render in Paper colours instead of being forbidden. |
| T-14 | Self-hosted, subsetted fonts with `font-display: swap` | **Open** | Fonts still load from Google Fonts through `<link>` tags in `index.html` (with `display=swap` in the URL). |

## 3. Data model (token inventory)

### 3.1 Semantic roles

Defined in `tokens.json` under `semantic`, emitted as `--pp-<role>` on `:root` and `.dark`, and exposed to Tailwind as `--color-<role>` (so `bg-canvas`, `text-fg-2`, `border-line`, ...).

| Role | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#F6F3EC` | `#14161B` | Page background |
| `card` | `#FFFDF8` | `#1B1E25` | Cards, panels, inputs |
| `line` | `#E4DDCF` | `#2A2E38` | Default borders and dividers |
| `line-soft` | `#ECE6DA` | `#22252D` | Subtle dividers inside cards, bar tracks |
| `line-strong` | `#8A8374` | `#6E7587` | Input borders and strong outlines (3:1) |
| `fg` | `#1D1B18` | `#E6E8EE` | Primary text |
| `fg-2` | `#4A463F` | `#B4B9C6` | Secondary text |
| `fg-3` | `#66615A` | `#8C92A1` | Tertiary text, hints, captions |
| `accent` | `#2340B8` | `#8FA6FF` | Links, primary actions, focus rings |
| `accent-strong` | `#1B3290` | `#B3C2FF` | Hover and pressed state of accent; on a sheet, titles and values written in ink |
| `link-sky` | `#172B86` | `#DCE3FF` | Links and text actions straight on the sky, not on glass or a sheet (4.5:1 or more on every sky; see "Text straight on the sky") |
| `on-accent` | `#FFFFFF` | `#14161B` | Text and icons on accent fills |
| `ok` | `#2D5A3A` | `#7CC49A` | Success text and icons |
| `ok-bg` | `#EEF3EC` | `#17241E` | Success panel background |
| `ok-line` | `#CFDDCB` | `#2A4236` | Success panel border |
| `err` | `#8A3B2E` | `#E58C74` | Error text and icons |
| `err-bg` | `#F7ECE8` | `#2A1B1D` | Error panel background |
| `warn` | `#7A5A12` | `#E2C06B` | Warning text and icons |
| `warn-bg` | `#F6EFDD` | `#242219` | Warning panel background |
| `sheet` | `#FFFEFA` | `#1B1E25` | Cahier: the sheet of paper a notebook page lies on |
| `pen` | `#B8433D` | `#E0827B` | Cahier: the teacher's red pen only (§3.10.1) |
| `margin` | `#E3B0AC` | `#5A3A3C` | Cahier: the sheet's pale margin line; decoration, never text |
| `pencil` | `#A39E94` | `#6B7180` | Cahier: pencil outlines and dotted leaders; never text |

The first nineteen roles are Paper (with `link-sky` for the sky); the last four are Cahier. They are declared like any role: `--pp-<role>` variables and `bg-`, `text-`, `border-`, `stroke-` and `fill-` utilities.

**The dark theme is neutral** (since 30 November 2026): a blue-black family with no brown or yellow tint, for the whole app. The owner found Paper's warm dark "yellowish", like a screen's night mode. The light theme did not change. Contrast in dark: `fg` 14.8:1 on `canvas` and 13.6:1 on `card`, `fg-2` 9.2:1 and 8.5:1, `fg-3` 5.8:1 and 5.4:1, `line-strong` 3.9:1 and 3.6:1, `pen` 6.1:1 on `sheet`; every pair in `contrastPairs` and `rampContrastPairs` is tested.

### 3.2 Generated ramps and old-scale aliases

`tokens.json` `ramps` define five 50-950 ramps: `surface` (warm neutrals), `accent`, `ok`, `err` and `warn`, emitted as `--color-<ramp>-<step>`. Step 600 or 700 equals the light role value and step 300 the dark one (`accent-600` `#2340B8`, `accent-300` `#8FA6FF`). The dark end of `surface` holds the dark Paper roles, so pages that still use the ramp through `dark:` variants match the neutral dark theme: `surface-700` is `line` (`#2A2E38`), `800` is `line-soft` (`#22252D`), `900` is `card` (`#1B1E25`) and `950` is `canvas` (`#14161B`). Steps 50 to 600 are the warm light values. Because a few light pages also use `surface-700` to `900` as ink, those texts became a cool near-black by day as well (a little darker than before). The ramps share their names with the roles, so ramp utilities such as `bg-ok-100` sit next to `bg-ok`.

`aliases` keep the previous palette names working by pointing each step at a Paper ramp, so pages that were never migrated still render in Paper colours:

| Old name | Points at |
|---|---|
| `primary`, `info`, `purple`, `violet`, `indigo`, `pink` | `accent` |
| `paper`, `ink` | `surface` |
| `success` | `ok` |
| `danger`, `rose` | `err` |
| `amber` | `warn` |

New code uses the role utilities, not ramps or aliases. Dark-mode ramp steps are still used by unmigrated pages through `dark:` variants.

### 3.3 Typography

> Sky: every font role is now Onest (see "The sky look"); the table below is the Paper and Cahier scale, whose sizes and names still apply but whose serif and Inter faces were replaced.

Source: `tokens.json` `type`.

| Token | Size / line-height | Family | Weight |
|---|---|---|---|
| `text-display`, `text-display-xl` | 40 px / 1.05 | Instrument Serif | 400 |
| `text-h1` | 34 px / 1.1 | Instrument Serif | 400 |
| `text-h2` | 26 px / 1.15 | Instrument Serif | 400 |
| `text-h3` | 22 px / 1.2 | Instrument Serif | 400 |
| `text-h4` | 17 px / 1.35 | Inter | 600 |
| `text-body-lg` | 17 px / 1.5 | Inter | 400 |
| `text-body` | 16 px / 1.5 | Inter | 400 |
| `text-small` | 14 px / 1.45 | Inter | 400 |
| `text-caption` | 13 px / 1.4 | Inter | 400 |
| `text-eyebrow` | 11.5 px / 1.2, tracking 0.13em | Inter | 600 |

Rules:

- The serif applies only through `text-display`, `text-display-xl`, `text-h1`, `text-h2` and `text-h3`. Those utilities force weight 400 (`!important`), so a stray `font-bold` cannot fake a bold serif.
- Plain `h1` to `h6` elements are Inter with tight tracking; they are not serif unless a heading utility is applied.
- Fonts (the Paper and Cahier values; in the sky look every font role is Onest): `font-sans` and `font-display` were Inter; `font-editorial` is Instrument Serif; `font-mono` is JetBrains Mono, used only for code-like labels.
- Eyebrows are uppercase (`text-eyebrow uppercase`).

### 3.4 Radius, spacing, depth, motion

> Sky: the radius scale is the one in "The sky look" (8 to 28 px, `panel`, `full`), and depth comes from glass; the table below is the Paper values.

| Group | Values |
|---|---|
| Radius | `sm` 10 px (small controls, pills), `md` 12 px (buttons, inputs, feedback panels; `rounded-xl`), `lg` 16 px (cards, dialogs; `rounded-2xl`), `full` (round icon buttons). `index.css` also keeps `rounded-3xl` 1.25rem and `rounded-4xl` 2rem for old page markup. |
| Spacing | 4 px base: 4, 8, 12, 16, 20, 24, 32, 48, 64 px. |
| Depth | Borders (`border-line`). One soft shadow, `shadow-card-elevated`, only on overlays: `Dialog`, `Drawer`, toasts and the user dropdown. The scrim is `rgb(20 18 15 / 0.55)` (`SCRIM` in `ui/overlay.js`). `shadow-card*` and `shadow-glow-*` tokens are retained for old page markup, recoloured to warm ink. |
| Motion | 150 ms for controls, 200 ms for bars and colour, `ease-out`. No bounce, shake or confetti in the library. |

### 3.5 Components (`components/ui/`)

See §4 for the accessibility guarantees. Wiki page [Frontend Design System](../wiki/Frontend-Design-System.md) has props and examples.

| Component | Purpose |
|---|---|
| `Button` | Variants `primary`, `secondary`, `quiet`, `danger`; sizes `sm`, `md`, `lg`; `loading`, `iconLeft`, `iconRight`, `asChild`. |
| `IconButton` | Round icon-only button; `label` is required. |
| `Input`, `Textarea`, `Select` | Text controls on a shared base (44 px high, 16 px text). `Select` is a native `<select>` with a chevron. |
| `Checkbox`, `Switch` | Native tinted checkbox; Radix switch with optional visible label. |
| `Field` | Wires label, hint and error to one control. |
| `Card` | Flat bordered surface; `padding`, `as`, `interactive`. |
| `Badge` | Status pill; tones `neutral`, `accent`, `ok`, `err`, `warn`. |
| `Dialog`, `Drawer` | Radix-based modal and edge panel (`side="bottom"` or `"right"`). |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Radix tabs. |
| `ProgressBar`, `SegmentedProgress` | Single and weighted multi-segment progress. |
| `FeedbackPanel` | Answer feedback (`correct`, `nearly`, `wrong`) with a polite live announcement. |
| `EmptyState`, `PageHeader`, `TriumphHero`, `Confetti`, `Skeleton*` | Screen-level and loading patterns, carried over and restyled. |
| `ComingSoonBadge`, `LearningLanguageFlag` | Small helpers imported directly, not through `index.js`. `LearningLanguageFlag` is the language pill: a neutral `Badge` with the language code ("FR"), whose accessible name is "Currently learning French" (`layout.learningLanguageAria`). |
| `Sheet`, `SheetLine`, `SheetBlock` | The sheet on the desk, a line of text with an optional note beside it, and a block of non-text content (§3.10.2). |
| `SheetTitle`, `SheetHeading`, `SheetSection` (a titled section and its gap), `SheetGap`, `MarginNote`, `SHEET_FOCUS` | The page title, a section heading, the space between sections, a note in red pen with its phone form, and the focus ring for controls on a sheet (§3.10.2, §3.10.3). |
| `Label` | The sticker of up to three headline numbers (§3.10.4). |
| `Mark`, `RuledList` | A teacher's mark; a ranking or list on the lines of the sheet (§3.10.5, §3.10.6). |
| `Cover`, `CoverField`, `CoverButton`, `CoverLink` | The notebook cover that sign-in and registration used (§3.10.8); no page uses it now, only the kit's Cahier gallery. |
| `Prose`, `Example`, `TranslationToggle`, `ReadingMarkdown`, `Formula` | The reading styles for lessons, grammar topics and the dictionary (§3.10.11). |
| `Postcard` | A postcard: title, summary, a stamp, and a back that turns over in place (§3.10.12). The front page is `components/news/FrontPage.jsx`, not a kit part. |
| `NotebookCover`, `Shelf` | A notebook seen from the front, and the shelf that lays covers out (§3.10.10). Cover colours come from `lib/coverColor.js`. |
| `ShortOnPhone` | A text with a phone form (below `md`) and a full form (from `md`). |
| Icons (`components/icons/`) | The 38 icons, imported from `components/icons`, not through `ui/index.js` (§3.10.7). |
| `cx` | Class-name joiner (exported from `index.js`). |

Toasts are not in `ui/`: `ToastContext` (`useToast().showToast(message, type, duration)`) renders a bordered card with the overlay shadow and separate always-mounted screen-reader regions (polite for most, assertive for errors). The stack stays at least 1rem above the screen's edge.

The message of a new badge (`components/BadgeMoment.jsx`) is a toast too: the same card (`TOAST_CARD`), put into the stack and the polite region through the slots `useToast()` gives. It holds the badge's own mark (`MarkWord`; up to three from `sm`, one on a phone), the name, one short line and a link. It stays 8 s, and longer while the pointer or the focus is on it. Below `lg` it stands at the top of the screen, over the header or an exercise's bar, so it never covers the answer buttons.

### 3.6 App shell (`components/Layout.jsx`)

The shell is the glass menu, the dictionary search and the sky (see "The sky look", before section 1). `Layout` renders the sky backdrop, the page in a scroll area that runs to the bottom of the screen, so the page scrolls on behind the floating menu (the scroll content ends with `--menu-clearance` of padding, and the same is the scroll area's bottom scroll padding, so the last of a page and anything scrolled into view rest above the menu; a fixed, pointer-events-none strip in the sky's ground colour softens the bottom edge, used instead of a mask on the scroll area because a mask would also mask the pages' fixed overlays; the top edge, where the page scrolls up under the header, gets a 20 px pointer-events-none strip (`data-scroll-fade-top`, class `scroll-fade-top`) hung from the bottom of the header, beside the scroll area and never around it, in the sky's colour there (the glow over the field) fading out, z-20 like the bottom one; page-local bottom UI is lifted by `--menu-clearance`: fixed bars and toasts at `bottom: var(--menu-clearance)`, the agent composer at `calc(var(--menu-clearance) + 1rem)`), the `GlassMenu` and the `DictionarySearch` button. A skip link ("skip to content") focuses `<main id="main-content">`. Each page declares its surface at its route with `<Surface>` (see Page patterns): a sheet page would declare a plain `<Surface>` and draw its own width (no page does today; the old padded column, `ColumnPage`, is gone); a sky page (`<Surface sky>`) has no column and sets its own width, and `focus` and `fill` change the shell around it (the chat, `assistant`, fills the scroll area). Each route is decided where it is declared; the router matches without case and ignores a trailing slash. Pages that are not on the sky sit on the `page-sheet`. The mode and the language pill no longer appear in the shell. The old sidebar, user menu and hand-built phone menu are gone; the dark-mode switch became the theme setting in Settings.

### 3.7 Legacy classes and the CSS structure

`index.css` keeps the old component classes (`.card`, `.btn-*`, `.badge-*`, `.input`, `.eyebrow-primary`, `.mode-*`, `.glass`, `.skeleton`, ...) re-pointed at Paper colours: flat fills, no gradients, no glow. They exist so unmigrated pages work and are not for new code. The `--mode-*` variables are flat copies of `--pp-accent`, `--mode-shell-tint` is `transparent` and `--mode-radius` is unused.

The order of `index.css` matters (Tailwind 4 layer set-up, preflight, tokens, `@theme`, the `space-y` and dark variant shims, then the `@layer utilities` block that stands in for Tailwind 3's component layer, then `@layer base`, then the unlayered reduced-motion rule). The file's comments explain each step; do not reorder it.

### 3.8 Tooling

| Command (in `frontend/`) | Purpose |
|---|---|
| `npm run tokens` | Regenerate `tokens.css` and `paper.tokens.json` from `tokens.json`. |
| `npm run tokens -- --check` | Fail if generated files are stale. Run in CI. |
| `npm run check:build` | Fail if the UI kit marker `data-ui-kit` is in `dist/assets/*.js`, or if a rule in `dist/assets/*.css` has only one of `backdrop-filter` and `-webkit-backdrop-filter` (run after `npm run build`). |
| `npm run kit`, `npm run kit:build` | Serve the UI kit on port 5180, or build it to `dist-kit/` (§3.9). |
| `npm run sweep` | Screenshot, contrast and style-probe sweep (see [Testing and CI](../wiki/Testing-and-CI.md)). |

### 3.9 The UI kit

The kit replaced the dev gallery (`/dev/ui`, removed). It is a separate board, not a route of the app.

- **Open it.** In `frontend/`, `npm run kit` serves it on port 5180 and opens `kit.html`. `npm run kit:build` builds it to `dist-kit/` (git-ignored, with relative paths, so the folder opens from any static server).
- **What it holds** (`frontend/src/kit/`): a tokens section (the sky colours of every phase and weather, glass, radii, type), a components section (the `ui/` components, the Cahier pieces and the icons), and screens in frames, with a "Page patterns" group for the five finished pilots and a "Places" group for the pages the place projects have moved onto their patterns. Each place project keeps its frames in its own file in `src/kit/places/` (ids prefixed with the project: the Ask place's `/agents` and `/agents/tuteur` in `places/ask.js`; Practice's `/practice/conjugation?verb=parler`, `/practice/quiz/1`, `/grammar/topics/passe-compose-avoir`, `/grammar/library` and `/today/review?id=5` in `places/practice.js`; Read's `read-lesson`, `read-news`, `read-topic` and `read-notes-review` in `places/read.js`; the You place's report, mistake journal, My notes, a shared note, the note editor, sign-in and the missing page in `places/you.js`, while Progress keeps its frame among the main screens; Practice 2's six `practice2-` frames, the mini-games and exam pages, in `places/practice2.js`; exam mode's `exam-mode-start`, `exam-mode-ce`, `exam-mode-co`, `exam-mode-paused`, `exam-mode-review`, `exam-mode-ee-start`, `exam-mode-ee` and `exam-mode-ee-review` in `places/examMode.js`, whose fixtures answer before Practice 2's exam replies) and its fixtures in its own file in `src/kit/fixtures/`; `PLACE_SCREENS` in `kitState.js` joins them. `PATTERN_SCREENS` stays the five pilots. A control bar picks the phase, the weather, the theme, the learner (Camille, learning French, or Lea, learning English) and the language.
- **How it fakes the API.** `vite.kit.config.mjs` swaps every import of `src/api/client.js` for `src/kit/fakeClient.js`. The fake client has the same interface: `get`, `post`, `patch`, `put` and `delete` answer `{ data }` from the fixtures (`src/kit/fixtures/`, made-up learners) after 120 ms, so loading states show as in the app. An unknown URL answers `{}`. No request leaves the page. The kit drives the sky by hand through the `override` prop of `SkyProvider`, so no sky is fetched or stored.
- **How frames work.** A screen on the board is an iframe of the kit page itself (`?frame=<route>`), so it has its own viewport: the phone frame gets the phone breakpoints, and the shell's fixed sky and menu sit inside the frame. A frame loads when it scrolls near and follows the control bar through `postMessage`, so a change never reloads it.
- **The app build never includes the kit.** `npm run check:build` (after `npm run build`, and in CI) fails if the marker `data-ui-kit` is in `dist/assets/*.js`.
- **Never serve `dist-kit/` from the app's own origin.** The fake client writes a token (`access_token`, value `ui-kit`) to `localStorage`, which would break the real app's sign-in on that origin. Use another port or host.

### 3.10 Cahier: the notebook (the previous look)

Cahier was the app's identity before Sky (see "The sky look", before section 1). It is kept as built: the learning pages not yet moved (their sheets, shelves, front page and postcards; the grammar hub and a news article are Library and Reading pattern pages on the sky now) still use it, on the page sheet (Progress, sign-in and registration are on the sky now, and Progress keeps its marks, ruled lists and red-pen notes on glass), and its pieces (`Sheet`, `Label`, `Mark`, `Cover`, the icons) stay in the library. The sky and Onest replaced the paper canvas and the serif type described below. Cahier is the app's identity: the French school notebook. Pages where the learner reads, writes or looks at their own record are a clean sheet of paper on the desk, with a pale margin line and notes in red pen; sign-in is the notebook's cover; icons are one pen line in ink blue. This section is what was built (sign-in was the notebook's cover); the intent and the options that were not taken are in the [design](../superpowers/specs/2026-11-29-cahier-kit-design.md) and in `docs/design/versions/v2-cahier/`. Wiki page [Frontend Design System](../wiki/Frontend-Design-System.md) has the practical guide.

Where it is used today: the sidebar, the phone menu, the shared components and the toast (icons and the language pill). Progress, sign-in and registration (the You place), the grammar hub and the grammar library (§3.10.10), a grammar topic (§3.10.11) and the Read pages, Topics, a topic, a lesson, the dictionary, News, an article, Discover, Documents and Our notes (News keeping its newsprint front page and Discover its postcards, §3.10.12), are pattern pages on the sky now. The other pages keep their layout until their family's project (§3.10.9).

#### 3.10.1 Colours

The four roles are in §3.1. What each is for:

| Role | For | Never for |
|---|---|---|
| `sheet` | The sheet a notebook page lies on (and the cover's label, as a fixed light value). | Cards or panels: those stay `card`. |
| `margin` | The pale margin line near the sheet's left edge. | Text. It is below 2:1 on purpose. |
| `pen` | Notes beside headings and lines, marks, and underlines that point at something to review. | A button, a navigation state, decoration (the one exception is the double frame of the cover's label, §3.10.8), a wrong answer (that keeps `err`). |
| `pencil` | The outline of a mark not yet earned, the dotted leader of a ruled list. | Text. |

- **Blue is the learner's ink:** `accent-strong` for titles and values written on a sheet, `accent` for icons, links and the main action. **Red is the teacher's pen only.** The active navigation item keeps Paper's 2 px accent bar, not a red one.
- `pen` is 5.3:1 on `sheet` in light and 6.1:1 in dark; the pairs `pen` on `sheet` and `card`, and `fg`, `fg-2`, `fg-3`, `accent` and `accent-strong` on `sheet`, are in `contrastPairs` and tested in both themes.
- The icon drawing rule is the only place red appears in an icon: one short stroke or dot (§3.10.7).

#### 3.10.2 The sheet on the desk

A notebook page is one clean sheet of paper lying in the middle of the canvas, like a page on a desk (the owner's choice on 30 November 2026, replacing the ruled sheet: "it's like paper, and it's like studying a real book or paper"). `Sheet` draws the canvas (`bg-canvas`, filling the content area: `min-h-full`) and on it the sheet: the `sheet` colour, a 1 px `line` border, corners of 6 px, no shadow, at most 760 px wide and centred, so on a wide screen the canvas shows on both sides. A pale margin line in `margin`, 1 px, runs the full height of the sheet 30 px in from its left edge (14 px below `md`); it is decoration (`aria-hidden`). There is **no ruling** of any kind.

- **Space around the sheet:** 40 px above and below from `lg`, 24 px from `md`, 12 px on phones; at the sides 40 px from `lg`, 16 px from `md`, and an 8 px gutter on phones, where the sheet fills the width (its border stays visible, so it still reads as a sheet).
- **Inside the sheet:** content starts 58 px from the sheet's left edge from `lg` (52 px from `md`, 30 px on phones), so 28 px right of the margin line (22 px, 16 px); 48 px on the right from `lg` (24 px from `md`, 16 px on phones); 40 px at the top and 48 px at the bottom from `md` (20 px and 32 px on phones).
- **Minimum height:** the sheet grows to fill the area it lies in less the space around it, so a short page still shows a page, not a small card.
- **Rhythm:** ordinary, well-proportioned spacing. There is no line grid and nothing has to be a multiple of 32 px. Sections are 40 px apart (32 px below `md`, `SheetGap`); a heading is 12 px above its content; the title has 28 px (20 px) below it; rows of a ruled list are 36 px apart.

The blocks: `SheetLine` (a line of text, with an optional `note` after it on the same baseline; the text shrinks and may truncate before the note does), `SheetBlock` (non-text content such as a label or a row of marks; it takes a `className`), `SheetTitle` (the page's `h1`: 40 px Instrument Serif, 34 px below `md`, in `accent-strong`; `tabIndex="-1"` and a `ref` so a page can move focus to it after a retry), `SheetHeading` (a section heading: 25 px Instrument Serif, an `h2` unless `level` says otherwise; like `SheetTitle` it wraps onto further lines, mid-word if it must, and its `note` stays beside it or drops beneath), `SheetGap` (the space between sections; no props), `MarginNote` (§3.10.3), the constant `SHEET_FOCUS` (the 2 px accent focus ring with a 2 px offset in `sheet`, for links and buttons on a sheet) and the class `sheet-hit` for links and buttons in a line of text (below). `SheetTitle` and `SheetHeading` take a `note` like `SheetLine`; the note sits beside the heading, outside the heading element, so the heading's accessible name stays its own. The old `lines` and `desktopOnly` props, the `.sheet-ruling` class and the 32 px line heights were removed with the grid.

**Touch targets.** A link or button in a line of text still needs a 44 px target. `sheet-hit` adds an invisible area at least 44 by 44 px centred on the element, out of the layout. Rules: put it on an element that is not clipped (`overflow-hidden` or `truncate` on the same element cuts the area off); two adjacent `sheet-hit` links overlap in a band of about 12 px and the later one wins; an inline link that wraps over two lines gets one hit box, not two.

#### 3.10.3 Notes in red pen

A note is a small piece of information written in red pen beside what it belongs to: `pen`, Instrument Serif italic 16 px (15 px below `md`), on one line. It is always information: a date, a count ("2 of 10"), a rank, "all time", "à revoir". Where it goes:

- **Beside a heading or line, after it:** "Badges  2 of 10", "Ranking  all time", the French date beside the notebook's first line. Pass it as `note`.
- **At the start of a row:** the rank in a ranking, the French date in a history list (`RuledList` puts them in one column), and "à revoir" before the link to the mistake journal (written as a `MarginNote` inside the line).

Keep notes short: about 12 characters on desktop and 6 on phones, so phones use short forms such as "29 nov." or "2/10". A note that is the only carrier of a fact (a rank) also has a screen-reader-only text. `MarginNote` (`full`, `short`, `lang`, `srText`) builds one, already in the pen's type: `short` below `md` and `full` from `md` (only the visible one is read), `lang="fr"` for the notebook's French words in an English page, and with `srText` the visible note is hidden from assistive technology, which reads `srText` instead ("2 of 10 earned"). Notes are real text in reading order: a heading's note is read after the heading, a row's rank or date before its name.

#### 3.10.4 The label

`Label` is the sticker of a learner's headline numbers: 1 to 3 items (a fourth is ignored, none renders nothing), each `{ caption, value, detail?, shortCaption?, shortValue?, fit? }`. It is 96 px tall, border included: `card` fill, a 1.5 px `accent` border, a second 1 px `accent` line 3 px outside it, radius 4 px, columns divided by `line` lines. A caption is 12.5 px `fg-3`; the value is Instrument Serif, 30 px (21 px below `md`), `accent-strong`; the detail is 12.5 px `fg-3` and is dropped below `md`, where `shortCaption` and `shortValue` replace the caption and the value. Text never wraps: it ends in an ellipsis, except in a `fit` column, which takes the width its value needs (used for the level name, which must never be cut). When the label is narrower than 18 rem (a container query) its columns stack as three one-line rows. No page uses the label now: Progress shows its numbers as `StatCard`s on the sky, where the level is still derived from `next_level` (the current level is `next_level - 1`, or the top level when `next_level` is null), never from the stored `level`, which can lag behind `total_xp`. The kit's Cahier gallery still shows the label.

#### 3.10.5 Marks

`Mark` replaces the emoji badge: `{ word, name, detail, earned }`, 128 px tall. Earned: one hand-drawn loop in `pen` (the same curve every time) around `word` in Instrument Serif italic (25 px; 17 px when the word is longer than three characters; 13 px when it has more than four wide characters, a space or a full stop not counting, so "20/20" fits its loop and "30 j." keeps the size of "7 j."), the loop 62 px (54 px below `md`), the name in `fg` semibold, and the date. Not earned: a dashed circle in `pencil`, no word, the name in `fg-2` and how far along the learner is. The drawing is `aria-hidden`; the accessible text is the name, then the detail.

The word inside each mark is what a French teacher writes, the same for every learner, and is never translated. It is chosen by the badge's rule (`criteria_type` and `criteria_value`) in `frontend/src/lib/marks.js`:

| Rule (`criteria_type`, `criteria_value`) | English name | In the mark |
|---|---|---|
| `quizzes_completed`, 1 | First quiz | Vu |
| `quizzes_completed`, 50 | Quiz master | 50 |
| `perfect_quizzes`, 1 | Perfect score | 20/20 |
| `streak_days`, 7 | Week warrior | 7 j. |
| `streak_days`, 30 | Month master | 30 j. |
| `total_xp`, 1000 | XP collector | B |
| `total_xp`, 10000 | XP legend | TB |
| `ai_conversations`, 10 | Good talker | Oral |
| `level`, 500 | Apprenti | A |
| `level`, 10000 | Expert | E |

A rule without a word of its own is written "Vu". Mark names are translated by the rule, not by the backend's English name (`gamification.badges.<criteria_type>_<criteria_value>`), and are **at most 13 characters** so a name is never cut at 390 px (the design called the badge "Conversationalist"; the app shows "Good talker"); `frontend/src/lib/markNames.test.js` fails when a name in either locale is longer.

#### 3.10.6 The ruled list

`RuledList` is a ranking or any list of name and value: an `ol` (with `role="list"`, because Safari drops list semantics when list styling is removed), one row of 36 px per entry. In each row the rank (or any short note, such as a date) comes first, in red pen, in a column shared by every row so the names line up (a list with no ranks has no such column), then the name, a dotted leader in `pencil` (decoration, `aria-hidden`), then the value in tabular figures. The learner's own name is `accent-strong` and semibold (its value stays plain ink) and `selfLabel` adds a text cue "(you)" so the row does not rely on colour. A long name ends in an ellipsis before the cue, which always stays visible; the value is never pushed out. Ranks are competition ranks: learners with the same XP share a rank ("1, 2, 2, 4"). The leaderboard is ordered by XP, then by user id, so ties keep a stable order.

#### 3.10.7 Icons

38 icons in `frontend/src/components/icons/`: the drawings are plain data in `defs.js` (an array of nodes per icon), `createIcon.jsx` turns a drawing into a component, `index.js` exports the 38 components (`TodayIcon`, `NotesIcon`, ...); the calls are marked pure so an icon nothing imports is not shipped. A component takes `size` (default 20), `className`, `title` (without it the icon is decorative and `aria-hidden`; with it the icon is an image named by the title), `mono` and other svg props.

**The drawing rule:** one pen line on a 24 by 24 grid, 1 unit of padding (all points between 1 and 23), stroke 1.5, round caps and joins, `currentColor` (set once on the svg, never on a node), no fill except a dot (a circle of radius at most 1.5), a rectangle's corner radius at most 1.5 (or a capsule: radius half the shorter side), 1 to 6 nodes using only `path`, `circle`, `rect` and `line`, and at most one node in the red pen (`pen: true`, drawn with `--pp-pen`). On a control that is not ink blue (a filled button, a disabled control) the icon is single-coloured with `mono`, which turns the pen stroke into `currentColor`. `scripts/icons/icons.test.mjs` and `scripts/icons/bounds.test.mjs` check all of it in `npm run test:unit`; `components/icons/icons.test.jsx` checks the components.

The set: navigation (Today, Notes, Topics, Discover, News, Assistant, Agents, Dictionary, OurNotes, Progress, Dictation, Pronunciation, Conjugation, Flashcards, Games, Grammar, Exam, and the four learning icons Vocabulary, Text, Video, Practice), controls (Menu, Close, ChevronDown, Search, Plus, Settings, LogOut, SidebarCollapse, SidebarExpand, Spinner, Inbox, and the learning icon Play) and states (the learning icon Check, and the four toast states Success, Error, Warning, Info), each with the suffix `Icon`. The six learning icons (Vocabulary, Text, Video, Practice, Play, Check) replaced emoji on the learning pages.

The language being learned is shown in the shell as a neutral pill with the language code ("FR", "EN"), not a flag emoji: a flag is a country, not a language. Its accessible name is "Currently learning French" and its tooltip says how to change it.

#### 3.10.8 The cover

`Cover` was the page for a visitor who is not signed in (sign-in and registration are on the sky now, and no page uses it; it is kept as built, and the kit's Cahier gallery shows it). It is an object, so it is **the same by day and by night**: its colours are fixed values declared once as `--cover-*` variables in `index.css` (fixed colours, like the notebook covers of §3.10.10 and the newsprint of §3.10.12; the label's colours are the light values of `sheet` (the label), `pen` (the frame), `accent-strong` (the wordmark and the values), `fg-2` (captions and copy), `line-strong` (the field underline), `accent` (the button, the link and the focus ring), `err` and `err-bg` (the error panel), plus white button text, a lighter blue for the busy button (`#5A70C8`) and `accent-200` for selected text, so selected text on the label keeps its light-theme colours). Below `md` the cover fills the screen: a deep blue (`#24378F`), a darker spine (`#16235E`, 14 px) on the left with a dashed stitch line, and the label up to 360 px wide, centred, with at least an 18 px margin to the spine and to the right edge. From `md` up the cover is a notebook lying on the app's canvas (paper by day, the neutral blue-black canvas by night): 560 px wide and 746 px tall, or the window height less 80 px if that is smaller, and taller when the label needs it, with corners of 6 px at the spine and 14 px on the other side and a 38 px spine. At every size the cover grows with the label, so a short window or a landscape phone scrolls instead of clipping it.

The label is a cream rectangle with a double frame in `pen` (light value), at most 360 px wide: the wordmark "Lingaru" (the page's only `h1`, Instrument Serif), the line "Your language notebook." (neutral, because the app teaches English as well as French and sign-in cannot know what the visitor studies), the error panel when there is an error (inside the label, above the fields, in the `err` colours, no shake), the fields, the button and the link to the other page. `CoverField` writes a field on a line: a caption above, the value in Instrument Serif on a 1.5 px underline (3.7:1), no box, 44 px tall with 20 px text (phones do not zoom). The words ("Open my notebook", "New here? Start a notebook", "Start my notebook", "Already have one? Open it") are in the translation files in both languages. Nothing animates.

#### 3.10.9 Night, the fixed vocabulary and what is not Cahier yet

- **Night.** Dark mode is the same notebook at night, in the app's neutral dark (§3.1): the sheet is a blue-black page (`#1B1E25`) on a darker desk (`#14161B`), the margin line a dim red, the pen a soft red, the ink a light blue. The cover and its label do not change; only the canvas around the notebook follows the theme.
- **The notebook's own words are French for everyone** and are not translated: "à revoir", the words inside the marks (§3.10.5), and the short French margin dates ("dim. 29 nov.", from `frontend/src/lib/frenchDate.js`, always `fr-FR`). Everything else on a Cahier page goes through the locale files, English and French.
- **Not Cahier yet.** The other pages keep their layout, emoji and inline icons until their family's project, in this order: learning (done in three stages: Topics, a topic page, the grammar hub, the grammar library, lessons, grammar topics, the dictionary, News, an article and Discover), practice (flashcards, dictation, pronunciation, conjugation, quizzes, mini games, exam practice), conversation and notes (assistant, agents, my notes, our notes), home (with the daily session), account (settings, mistake journal, documents).

#### 3.10.10 The shelf, the cover colours and the filter group

**NotebookCover** (`components/ui/NotebookCover.jsx`) is one notebook seen from the front: a single link to `to`. It is a flat 3:4 cover with a darker spine and a dashed stitch on the left and, on the cover, the small cream label of the sign-in cover (`--cover-label`, `--cover-frame`, `--cover-ink`) holding the `title` in Instrument Serif (three lines, then an ellipsis) and the `subtitle` beneath it (left out when empty or equal to the title). Under the label, on the cover, a short `meta` line written by the caller ("3 lessons"; a topic not yet started shows its lesson count, not progress). No shadow and no ruling. The cover grows taller than 3:4 rather than cut off a label. Hover draws a quiet 1 px outline and nothing moves; focus is the 2 px accent ring with a 2 px offset.

**Progress is written in red pen on the cream label**, never on the cover: red on the dark covers cannot reach 4.5:1 while it does on cream. Nothing is written when `done` is 0 or `total` is unknown; "2/3" once started; the teacher's "Vu" (a loop, as in a `Mark`) when `done === total`. `unit` words the progress for screen readers: `lessons` (default, "1 of 3 lessons done") or `topics` ("4 of 9 topics mastered"); a finished notebook reads "Finished". The link's accessible name is the title, the subtitle when shown, the meta and the progress in words. "Vu" is French and never goes through the locale files.

**Shelf** (`components/ui/Shelf.jsx`) is a list (`role="list"`, named by `label`) of covers laid on the canvas, one per item. The number of covers across follows the shelf's own width (the breakpoints were set for the old sidebar and still hold): 2 below 512 px (every phone), 3 from 512 px, 4 from 672 px, 5 from 896 px and 6 from 1024 px, so a cover stays about 150 to 180 px wide. Each item is as tall as its row, so a cover that grows keeps the row's bottoms in line.

**The cover colours** are the second set of fixed colours, declared once as `--nb-<key>` (the cover) and `--nb-<key>-spine` in `index.css`: navy `#2E3D6B`, forest `#2F5A4A`, brick `#7A3E3A`, slate `#44535F`, plum `#5E3A55`, ochre `#7A5F33`, each with a darker spine. A notebook looks the same by day and by night. `lib/coverColor.js` exports `COVER_COLORS` (the keys, in shelf order), `coverColor(id)` (the key for an id: the keys taken in turn, so a topic always has the same colour and neighbours differ; a value that is not a finite number gets the first) and the class maps `COVER` and `SPINE`, written out in full so Tailwind sees every class. Use the maps, never a colour value, in a page.

**Level filters are a filter group, not tabs.** The chips that choose a level on Topics (and the grammar hub) are plain buttons in a `role="group"` with an `aria-label`, each with `aria-pressed`, at least 44 px high. They filter one list; they do not switch panels, so they are not `Tabs` (which would also have cost bundle size). **Titles wrap:** `SheetTitle` breaks a long title onto further lines (also mid-word when needed) and its `note` drops beneath it instead of squeezing it. `ComingSoonBadge` was restyled to the same small pill on every page that uses it.

### 3.11 Exam mode

Exam mode (`/exam-prep/:section/exam/:sessionId`, reading, listening and writing, learners of French) is the one page that is deliberately not on the sky. It imitates the plain test software of the TCF, so a learner practises in the conditions of the day: a flat grey frame, white panes, black text, one blue accent, no glass, no weather and no motion beyond a colour change and the progress bar, whose width animates (200 ms) only under `motion-safe`. The route is still declared `<Surface sky focus>`, so the app's own layers behave as on any focus page, but the exam draws its own full-viewport layer over them.

- **The frame** (`components/exam/ExamFrame`): `fixed inset-0 z-45`, over the app menu and header (z-40) and under the quit confirm (z-50, a Radix dialog with its scrim). Nothing of the app shows through or over it. The top bar holds "TCF, <section>", the timer with its "Temps restant" label and the question counter with a progress bar; the bottom bar holds "Pas de retour en arrière, comme à l'examen" and the two actions. The page that is not a question (loading, an error, the review) uses the same layer (`components/exam/PlainLayer`).
- **The start screen** (`pages/ExamStart`, `/exam-prep/:section/exam/start`) is in the same plain layer: the size of the test, the "Le chrono" radio pair ("Avec chrono" by default, described as "Jusqu'à 24 min, avec pause possible." from the server's sizes, or "Sans chrono"), "Commencer" and "Retour". With a test of the section unfinished it says that a new one ends it, and links back to it. Writing has no size line. It has a second radio group, "Ce que tu passes": "Épreuve complète" (by default, "3 tâches, 60 min") or "Une tâche", which opens "Quelle tâche" ("Tâche 1" to "Tâche 3", each "60 à 120 mots, 15 min" from the server's sizes). The clock's line follows the choice, and "Un mot = ce qui est entre deux espaces." stands under the groups. The two groups are side by side from `sm`.
- **The writing screens** (`pages/ExamWriting`, then `components/exam/WritingReview`): the same frame, wider. The top bar holds the task steps (full test only; a check and "minimum atteint" for screen readers once a task reaches its minimum) and the clock. Two panes from `md`: the task on the left (instructions and, for task 3, the two documents), `components/exam/WritingPane` on the right (accent bar, plain textarea, word count against the range, save state); stacked below `md`. The bottom bar holds "Tâche précédente", "Tâche suivante" and "Terminer l'épreuve", whose confirmation shows the time left and the tasks under their minimum. The result, in the plain layer, shows the total out of 20, the estimated level and the clock line, then each task with the learner's text, its word count and its grade; an empty task says "Tâche vide, 0 sur 20".
- **The pause screen** (`components/exam/ExamPausePane`) stands in the frame in place of the content, which is removed, not covered: "Épreuve en pause", the time left or spent, and "Reprendre". The frame's Pause is named "Mettre l'épreuve en pause" and a recording's own Pause, shown only while it plays, "Mettre l'écoute en pause"; both show the word "Pause".
- **Tokens.** The `exam` group in `tokens.json`: `frame` `#E9ECEF`, `pane` `#FFFFFF`, `ink` `#1B1F24`, `ink-2` `#4A525C`, `line` `#C9CFD6`, `accent` `#1E3A8A`, `pick` `#E8EEFB`, `warn` `#8A5A00`, `bad` `#A12622`, emitted as `--exam-*` and `bg-exam-*`, `text-exam-*` and `border-exam-*` utilities. Each has one value, identical in light and dark mode: test software does not follow the app's theme. The contrast pairs are gated in `scripts/tokens/contrast.test.mjs` (`examContrastPairs`).
- **Why it is not on the sky.** The sky is the app's calm; the exam is meant to be a little cold. Practising on a familiar pane would make the real test feel like a change. It also keeps the timer, the letters A to D and the one blue action at full contrast on every device.
- **State is never colour alone.** The timer's states (`ok`, under 5 minutes, under 1 minute) change the border and add words; a review row says Correct, Wrong or Not answered in words.
- **On the hub** the entry sits under the section's tile, on glass, as the rest of the hub: "Mode examen" with "Épreuve courte, avec ou sans chrono" (Reading and Listening), a link to the start screen, or "Reprendre" while a test is unfinished, with the time left ("il reste 12 min"), "En pause, il reste 12 min" or "Sans chrono", and further down a small underlined "Nouvelle épreuve" link to the start screen. Writing's line is "Complète ou une tâche, avec ou sans chrono". Reading, Listening and Writing have one, only for learners of French.
- **In the kit** eight frames show it: `exam-mode-start` (the start screen, with a test unfinished), `exam-mode-ce` (a reading test in progress), `exam-mode-co` (a listening test before its play), `exam-mode-paused` (a reading test on the pause screen), `exam-mode-review`, and for writing `exam-mode-ee-start`, `exam-mode-ee` (a one-task test on task 3, with its documents and some text) and `exam-mode-ee-review` (a marked full test, one task empty); the hub frame is Practice 2's Exam prep, with a running listening test (`places/examMode.js`, `fixtures/examMode.js`).

### 3.12 Training mode

Training (`/exam-prep/EE/training/:sessionId`) has exam mode's layout in the app's own look, so the step to the real test feels natural. It is an exercise in focus on the sky: the Exercise bar, then one `glass-sheet` panel.

- **One set of pieces, two looks.** `WritingTask`, `WritingPane` and `WritingReview` are exam mode's. `TRAINING_COLOURS` (`components/training/colours.js`) gives the `--exam-*` variables the theme's values on that panel only, so every theme works and the exam keeps its plain colours.
- **The panes.** Below `md`: the task, the help (closed at first), the writing. From `md`: the task with the help under it on the left, the writing on the right. From `xl`: task, help and writing side by side. The reading order never differs from what is seen. From `md` the writing stays in sight (sticky) while the help scrolls.
- **The help panel** is a disclosure with one per group of phrases, starters open. A phrase is a button with the French and its English under it (`lang` on each); a tap puts it at the caret, at the end of a text not touched yet, never over what is written, and focus goes to the text.
- **"Je bloque"** keeps focus while it waits and puts its answer in one status. A failure is a plain line, not an alert: nothing is lost.
- **Two texts** (`TwoTexts`, `TextVersion`), when another device saved first: both in full, side by side from `md`, one under the other below, each with its number of words, "Garder ce texte" and "Copier". Neither button is stronger than the other. The heading takes focus.
- **On the hub** three short lines above the tiles say what the exercises, "Mode examen" and "Entraînement" are for. The four sections stand side by side from `lg`, two by two below, and share their rows (subgrid): the tile, "Mode examen", "Entraînement", then the small links. A section without actions is as high as the other tiles.
- **In the kit:** `training-ee-start` and `training-ee`.

## 4. Rules and accessibility guarantees

Rules for all new UI code:

- Use role utilities (`bg-canvas`, `bg-card`, `text-fg`, `text-fg-2`, `text-fg-3`, `border-line`, `text-accent`, ...). Do not use `dark:` variants together with semantic tokens: the tokens already flip with `.dark`.
- No gradients and no coloured glows. Depth comes from borders; only overlays carry a shadow.
- No emoji in chrome (navigation, buttons, controls). Emoji are allowed as content (for example a game's identity). Icons come from `components/icons/`, which are `aria-hidden` unless given a `title`.
- Red (`pen`) is for the notebook's annotations only: never a button, a navigation state or decoration (§3.10.1).
- Touch targets are at least 44 px. Where a control looks smaller (`Button` and `IconButton` `size="sm"` are 36 px, `Switch` is 28 px tall), an invisible overlay extends the hit area to 44 px.
- Focus ring: 2 px `accent` with a 2 px offset on every interactive element, keyboard focus only (`focus-visible`).
- Text colours meet 4.5:1 and input borders and focus rings 3:1 against their background; token pairs are checked by unit tests.
- No arbitrary font sizes: use the type scale. Serif only through the heading utilities.
- Respect reduced motion: animations use `motion-reduce:` variants or rely on the global rule.

Guarantees by component:

| Component | Guarantee |
|---|---|
| `Button` | 44 px hit area; `loading` keeps the width, sets `aria-busy` and disables the button; with `asChild`, a disabled or loading button is `aria-disabled`, inert and swallows clicks. |
| `IconButton` | `label` is the accessible name; the dev build logs an error when it is missing. |
| `Field` | Generates ids; `aria-describedby` points to the hint and error; `aria-invalid` follows `error`. |
| `Input`, `Textarea`, `Select` | 16 px text (no iOS zoom on focus), 3:1 border, `aria-invalid` turns the border to `err`. |
| `Checkbox`, `Switch` | 44 px target (the Checkbox wrapper is a `<label>`, so a tap anywhere in it toggles the box; its focus indicator is an outline); `Switch` is a Radix `role="switch"` with `aria-checked`. |
| `Dialog`, `Drawer` | Focus trap, Escape and outside click close, scroll lock, focus restore to the opener, `title` is the accessible name, clicks on toasts do not close them. |
| `Tabs` | Roving focus and arrow keys (Radix); 44 px triggers; the focus ring is drawn inset because the list clips vertically. |
| `ProgressBar`, `SegmentedProgress` | `role="progressbar"` with `aria-valuemin`, `aria-valuemax` and `aria-valuenow`; values are clamped to 0..1. |
| `FeedbackPanel` | Verdict announced once through a polite live region that is set after mount and cleared; use `announceKey` to repeat an identical verdict for a new question. |
| `Skeleton` | `aria-hidden`; the pulse stops under reduced motion. |
| `EmptyState` | Icon is `aria-hidden`. On the `success`, `info` and `warn` tones an icon component is drawn `mono`, all in the tone's colour; on `neutral` it keeps its red stroke. |
| `Sheet` and its blocks | Content order is reading order; the margin line is decoration. Where a note carries information the line itself does not (a rank), a screen-reader-only text says it in words. A link in a line of text gets a 44 px hit area (`sheet-hit`). |
| `Mark` | The drawing is hidden; the accessible text is the name, then the detail. |
| `Cover` | The page's `main` landmark and only `h1`; a real `<label>` per input; an error is one `role="alert"` tied to the fields it is about with `aria-invalid` and `aria-describedby`, and focus moves to the first field in error on each failed submit. |
| Toast | Visible stack is not a live region; separate polite and assertive regions announce each toast once; dismiss button is 44 px. |

## Page patterns

Five patterns turn a page into a calm, personal page on the sky: Exercise, Reading, Library, Chat and Settings. Each is a small set of pieces in `components/patterns/<name>/` (the page keeps its state, data calls and handlers; only its markup moves into the pieces). The design is in `docs/superpowers/specs/2026-12-14-page-patterns-design.md`.

### The Surface declaration

A page declares where it sits at its route in `App.jsx`, with `<Surface>` (`components/shell/Surface.jsx`):

| Declaration | Meaning |
|---|---|
| `<Surface>` | The page sheet (a page not yet moved). The default. |
| `<Surface sky>` | On the sky, no sheet; the page sets its own width. |
| `<Surface sky focus>` | On the sky, and the header, the glass menu and both scroll fades step aside; `--menu-clearance` becomes the safe area. For an exercise. |
| `<Surface sky fill>` | On the sky, filling the scroll area's height. For a chat. (`fill` without `sky` gives a sheet that fills the height.) |

It replaced the path lists (`REDESIGNED`, `onGlassSheet`, `fullHeight` in the Layout) because four place projects would all have edited one shared list. Now each page owns its line. The sheet is drawn while rendering, and `focus` and `fill` reach the Layout through a layout effect, so no page paints a frame on the sheet and then flips. There is one `Surface` per route, never nested. A page's own pieces read it with `useSurface` (`shell/surfaceContext.js`).

**Pages outside the shell.** Sign-in and registration (`<Surface sky focus>`) and the not-found page (`<Surface sky>`, the catch-all route) sit outside the `Layout`. There is no header, menu or scroll fade to step aside, so the declaration only puts the page on the sky; with no `Layout` there is no `<main id="main-content">` either, and each of these pages draws its own `main`, centred, at most 32 rem wide. Sign-in and registration are one Settings group (`SettingsGroup level={2}`) under the wordmark, with a `SettingsRow` per field, built on `AuthPanel` (`components/auth/`); the missing page is one empty `PageState` with a way back to Today. Their tests check their lines with `publicRoute(path)` (below), not `shellRoute`.

### The patterns

| Pattern | Declaration | Pieces and main props | Shared classes (`styles.js`) |
|---|---|---|---|
| Exercise (`patterns/exercise/`) | `<Surface sky focus>` | `ExerciseBar` (`title`, `done`, `total`, `backTo`, `titleId`: an optional id for the name, so a card that holds several prompts, such as Today's review, is named by the exercise), `ExerciseCard` (`labelledBy`), `AnswerButtons` (`options` of `{ key, label, tone, onChoose }`, up to `MAX_ANSWERS`, `label`, `keysHint`, `disabled`, and an optional `busy`: the buttons are held but stay enabled and in the tab order with `aria-disabled`, so the one that had focus keeps it while an answer is on its way or a fast game's result shows), `ExerciseFeedback` (`correct`, `given`, `expected`, `why`, `lang`, and an optional `noAnswer`: the learner gave nothing, so "No answer" is said in words in the interface's language, never struck through, before the right answer; and an optional `mostly`, with `correct`: right but for its accents, so "Mostly right" and the right word in `warn` (amber, never `err`), then a line naming the letters to mind and what was written; and an optional `repeat`: the question was answered before, so the first answer shows, with one line that says it counts), `ExerciseEnd` (`right`, `total`, `review`, `onAgain`, `backTo`, `backLabel`, and three optional extras: `children`, drawn under the counts, such as each answer of the round; `action`, a secondary link or button that joins the row between Again and the way back, such as Next lesson; and `summary`, a node drawn in place of the two count lines, for a page whose result is not a count of right answers, such as Match pairs' "6 pairs in 9 moves" or an exam's score and level), `useExerciseKeys` (`bindings`, `onLeave`), `focusExerciseCard()` | `EXERCISE_PAGE`, `EXERCISE_BODY`, `EXERCISE_ACTION` (`primary`, `secondary`), `MAX_ANSWERS` |
| Reading (`patterns/reading/`) | `<Surface sky>` | `ReadingSheet` (`back` of `{ to, label, onClick }`, `onClick` optional, for a page whose Back goes back a step in the history; `meta`, `title`, `titleRef`), `ReadingMeta` (`chips`), `MarkedText` (`text`, `items` of `{ text, meaning }`, `lang`, `meaningLang`, `action`, `actions`), `WordCard` (`word`, `meaning`, `lang`, `meaningLang`, `action`, `actions`), `ReadingTools` (`listen`, `translation`), `markWords(text, items)`, `sentenceAround(text, start, end, max)` | `READING_FOCUS` (on the sheet), `READING_TOOL` |
| Library (`patterns/library/`) | `<Surface sky>` | `LibraryHeader` (`eyebrow`, `title`, `line`, `filters` of `{ options: [{ value, label, meta, name, lang }], value, onChange, label }`, `moreFilters`: an optional list of more filters of the same shape, each drawn as its own labelled row under the first, such as the grammar library's level and mastery, under its category in `filters`), `ContinueCard` (`label`, `title`, `line`, `progress`, `to`), `StatCard` (`label`, `value`, `action`, and an optional `detail`, a second line under the value), `TileGrid` (`label`), `Tile` (`title`, `status`, `progress`, `to`, and an optional `lang`: the title's language when it is not the interface's, such as an exam section's French name, which also lets a long word hyphenate in that language), all inside `LIBRARY_PAGE` | `LIBRARY_PAGE`, `LIBRARY_SKY_LINK` |
| Chat (`patterns/chat/`) | `<Surface sky fill>` | `ChatThread` (`label`, `composer`), `Bubble` (`from` me or tutor, `label`, `action`, `footer`), `Correction` (`wrong`, `right`, `why`, `onDismiss`, `dismissing`), `Composer` (`label`, `sendLabel`, slots `voice`, `tools`, `above`, `hint`), `ChatSideList` (`items`, `onSelect`, `onNew`, `searchLabel`; from `lg` it is the only list of chats, the page bar's buttons for it are `lg:hidden`) | `CHAT_PAGE`, `CHAT_TOOL` |
| Settings (`patterns/settings/`) | `<Surface sky>` | `SettingsLayout` (`title`, `sections`, `current`, `basePath`, children as a function of the section key), `SettingsGroup` (`title`, `description`, `tone`, `level`: 3 under `SettingsLayout`, 2 on a page of its own; the group is one glass panel whose header, at its top, holds the title in `fg` and the line in `fg-2`, so the section column begins with a glass edge level with the section list), `SettingsRow` (`label`, `hint`, `control`, `htmlFor`), `Segmented`, `Stepper` | `SETTINGS_PAGE`, `SETTINGS_FIELD` |

Every pattern keeps its shared classes in its own `styles.js`, named `<PATTERN>_<NAME>`, and its barrel (`index.js`) exports them; a component file exports components only. The focus ring on glass and on the sky is `GLASS_FOCUS` (`components/ui/focus.js`), defined once and used by every pattern and page; only the sheets have their own (`SHEET_FOCUS`, `READING_FOCUS`), offset over the sheet.

### What every pattern shares

`components/patterns/index.js` holds the pieces that are not one pattern's:

| Piece | Use |
|---|---|
| `PageState` (`kind`, `message`, `on`, `action`, `onRetry`, `messageRef`, `id`) | The loading, empty and error states of every pattern page, in one calm voice. **Loading** is a quiet line announced as a status (`common.loading` unless `message` names what loads), never a skeleton: `fg` on the sky, `fg-2` inside a panel. **Empty** is one plain `fg` line with an optional `action`. **Error** is one line in `err`, an alert, with Retry when the page passes `onRetry`; `messageRef` goes to `useRetryFocus`. `on="sky"` (the default) is a state straight on the sky: empty and error then stand on their own glass panel, because `err` is gated on glass and the sheet, not on the sky. `on="panel"` is a state inside a glass panel, a card or a sheet: no box of its own. The Layout's loading line uses it too. |
| `Expandable` (`items`, `renderItem`, `limit`, `shown`, `as`, `listProps`; or `maxHeight` and `children`; `moreLabel`, `lessLabel`, `open`, `onOpenChange`, `id`) | A long block that shows a part and the rest on demand, under one quiet toggle ("Show more", or the page's words such as "Show all 8 questions"; "Show less" when open) with `aria-expanded`, `aria-controls`, `GLASS_FOCUS` and a chevron that does not move under reduced motion. **By items**: the first `limit` items, or the page's own rule `shown(item, index)`; hidden items stay mounted with `hidden` (state kept), and the item that holds focus is never hidden (`renderItem` is told `focused`, for a page that also hides by a rule of its own). **By height**: content taller than `maxHeight` by more than a few lines is clamped with a soft fade at its bottom edge, a mask on that block alone (`EXPANDABLE_FADE`), never on `main` or its ancestors, so it has no colour of its own; it keeps a little room for focus rings (`EXPANDABLE_ROOM`), and focus moving into the clamped part opens it. Nothing is stored: the open state lasts while the page is open. Closing brings the toggle back into view. Its classes are in `patterns/styles.js` (`EXPANDABLE_TOGGLE`, `EXPANDABLE_FADE`, `EXPANDABLE_ROOM`). Today uses it for the practice panel (by items) and for a long article text or list of examples (by height). |
| `StruckAnswer` (internal) | The wrong answer struck through in `err` with the right one beside it in `ok`, each with a hidden label for a screen reader. Chat's `Correction` and the Exercise's `ExerciseFeedback` are built on it. |

A `Correction` given `onDismiss` adds a quiet **"Not a mistake"** button under the why, on its own sheet-filled inset (a caption-size underlined text button, at least 24 px tall, `GLASS_FOCUS`); `dismissing` marks it aria-disabled (it keeps focus) while the page removes the correction. Without them the correction is drawn exactly as before. The Assistant uses it in the learner's bubble footer (`Bubble`'s `footer`).

`ExerciseFeedback` is the result of an answer, in the card under the answer area: a right answer says "Right" and shows it in `ok`; a wrong one says "Not quite", strikes the learner's answer through and puts the right one beside it, then an optional short why. An answer right but for its accents (`mostly`) counts as right and says "Mostly right": the right word in `warn`, then "Mind the accent: ô. You wrote hopital." A grammar answer typed without its accents (`spelling`, from the server) is simply right: one calm `fg-2` line, "Good. With the accents: reçois.", takes the place of the verdict and the answer (`Spelling`, which Today's `SessionQuestion` shows too). The verdict is a word, never only a colour, and the whole result is announced once in a polite status. A page keys it by the question, so each answer is announced anew.

### Rules every pattern page follows

- **On-sky text.** Text straight on the sky uses the on-sky tokens (`fg`, `link-sky`), never a muted token; muted tokens are only for glass and sheet. Glass panels, bubbles and cards carry their own contrast.
- **The learner's bubble** has its own sky layer, the `sky.bubble` token (utility `glass-bubble`). `fg` on it is gated over every phase and weather (`bubbleTextPairs` in the contrast gate). A `Correction` brings its own sheet-filled inset so `err` and `ok` keep their contrast.
- **The reading sheet** uses `--sheet-fill` with no backdrop filter, like the page sheet, so it never becomes the containing block of a fixed overlay.
- **Focus.** Every exercise page calls `focusExerciseCard()` itself after a step that removes the control that had focus (a reveal, an answer, the end, a Retry, a new round), but not on first load. A step that shows a new text answer field lets that field take focus instead (`autoFocus`). Today's review focuses its card when the review arrives, because the control that opened it (Start, or Review again) is gone; after an answer in its long list, focus goes to that question's answered block (its result, read out), not to the card, so the learner keeps their place. Keys: Escape leaves, digits choose answers, and a page binds its own keys through `useExerciseKeys` without reusing another part's keys. The hook reads the latest bindings from the same commit as the DOM, so a key pressed the moment a timed step shows its next item is not lost.
- **Again.** `ExerciseEnd`'s "Again" is a button that calls the page's `onAgain`; the page starts a new round itself (Flashcards remounts its round with a new key) and asks for its items anew. Nothing depends on the address.
- **States.** Loading, empty and error are `PageState`, never written by hand. A page that can load again passes `onRetry` and keeps `useRetryFocus`. An exercise's designed "nothing to do" card (Flashcards' "nothing due") and its end are its own cards, not empty states.
- **First occurrence marking.** `markWords` marks a word or phrase once, at its first occurrence, whole words only, longest first, ignoring case and accents' composition. Only the text being learned is marked, never its translation. A marked word opens a `WordCard` with two actions: Look it up (the dictionary link, `?word=`) and Save to flashcards. A page passes them as `MarkedText`'s `actions`, a function of the word, and takes Save from `useSaveWords({ words, source, sourceId })` (`hooks/useSaveWords.js`): the hook asks once which of the page's words are already saved, and each word's Save reads "Saved" with a check (`aria-disabled`, so focus stays on it) once it is in the learner's flashcards, busy while it saves (a second tap sends nothing), or keeps Save with a quiet note when the save failed. The example saved with the word is the sentence it was tapped in (`sentenceAround`, at most 300 characters, the word always in it). The article and the lesson mark their words this way; a page that passes only `action` keeps the one action.
- **French signs stay with their word.** French running text (the reading texts and their translations, `Example` sentences, Our Notes definitions, the day's article and its questions' choices, news titles, dictionary definitions, a video's transcript, the quiz of a French note, exam texts, questions and choices) goes through `frenchSpaces(text, lang)` in `lib/text.js` as it is shown: the space before `:` `;` `?` `!` `»` and after `«` becomes a no-break space, one character for one. Any `lang` but `"fr"` is left alone. It is for display only: what is stored, sent, spoken, compared with an answer or cut as a word's sentence is the text as written.
- **Mini-games share `components/games`.** `useMiniGame` holds a round (its items, one answer per item, the end, the score sent once, Again in place, late answers after leaving dropped), `GameShell` the bar and the loading, short, error and unavailable cards, `GameResults` the end on `ExerciseEnd`, `GameTimer` and `useCountdown` the clock. A new game uses them and keeps only its board.
- **The games hub's cards have hosts.** `/mini-games` is a Library page whose games are `GameCard`s (`components/games/`), not `Tile`s: one glass link per game with its host's mark (`HostMark`), the title, "with <host>", three keyword pills (skill, length, input) and the last result at the foot. The grid is one column on a phone, two from `sm`, three from `lg`, with equal rows from `sm`. The host is, for now, one of the app's agents, chosen in `lib/gameHosts.js` (game to agent slug, agent to a Sky ramp tone); the mark is its monogram on a disc of the ramp's 600 by day (white letters) and 300 by night (`surface-950` letters), pairs gated in `rampContrastPairs`, with a soft ring of the same tone; the pills take the tone's pale wash (50 by day, 900 at night) under `fg`. A missing agent is a neutral disc with the games icon. The monogram is drawn from `data-monogram` by CSS (`before:content-[attr(...)]`), not written in the DOM, and the card's parts are spaced by plain " " text nodes, so the card's text matches its accessible name (axe `label-content-name-mismatch` is clean). Colour is never the only sign: the host is named in words and the mark is `aria-hidden`. The mark leans (lift and 6 degrees, 200 ms, `ease-out`) only while its card is hovered or focused, `motion-safe` only. `HostMark` is the one component to replace when the games get characters of their own.
- **A busy focused button is `aria-disabled`.** A button that has focus and becomes busy (Start, Submit, Listen while playing, an answer while its result shows) carries `aria-disabled="true"` and a guard in its handler, never `disabled`, so focus stays on it; the guard is a ref, so keys faster than React's renders still count once.
- **Timers, sound, the microphone and polls stop on leaving**, and on every move to the next item: a request, a timer or a poll that settles after the page unmounted, or after Again began a new round, sets no state, shows no toast and never navigates.
- **Bottom bars** sit above the menu (`--menu-clearance`), and nothing a pattern adds creates a containing block for fixed overlays.
- **Settings sections** live in the URL, `/settings/:section`; on a phone `/settings` is the section list. On a wide screen a section begins with a group's glass panel, level with the section list: nothing stands on the sky above it (a line that introduces a section, such as Mini Games', shows on a phone and is `lg:sr-only` on a wide screen). A group's panel is glass, so a fixed overlay (a toast, a dialog) sits outside the group. The width is read while rendering (a media query), so nothing flips after the first paint.
- **Tiles in a grid share a height.** Tiles or cards side by side in a grid all take the tallest one's height, across rows too: the grid has equal rows (`auto-rows-fr`, from the breakpoint where tiles sit side by side) and each tile fills its cell (`h-full`), its content at the top and any footer at the bottom (`mt-auto`), so a short line never makes a smaller tile. The hub pages (`HubPage`, `HubTile`), the library's `TileGrid`, Agents, Mini Games, Exam prep, the report's sections and the Assistant's starters do this. A long list whose cards vary a lot (Documents, My notes, the Discover postcards, the shelf) only shares the height within a row (the grid's default stretch, cards `h-full`). A phone's single column keeps each tile's own height, and nothing clips the text: the height grows to fit.
- **List items keep a gap, and hover is not chosen.** In a list of pills (the Settings section list), items keep a small gap (`gap-1`) so two highlighted pills never touch. The chosen item is the solid sheet pill with bold text (`SETTINGS_ITEM_CHOSEN`); a hovered one only takes a faint tint of that fill (`SETTINGS_ITEM_HOVER`, 40 %), never the same pill, by day and at night.
- A new colour is a token in `tokens.json` and joins `contrastPairs`. WCAG AA on glass, the sheet and the sky, visible keyboard focus on glass, 320 px, reduced motion, English and French strings with identical keys, no emoji, no em-dash.

### Checking where a page sits

Each page checks its own route, in its own test, one way: `shellRoute(path)` from `src/test/routeTable.js` reads the route from `App.jsx` (whitespace folded) and says whether it is in a pathless group (`inGroup`, always false now that the column group is gone). A page outside the shell uses `publicRoute(path)` from the same file, with the path as `App.jsx` writes it (`"/login"`, `"*"`); it reads only the routes before the shell's own route and the catch-all, and gives `{ element }`, or `undefined` when there is no such route.

```js
import { publicRoute, shellRoute } from "../../test/routeTable";

expect(shellRoute("news/:id")).toEqual({ element: "<Surface sky><NewsArticle /></Surface>", inGroup: false });
expect(publicRoute("/login")).toEqual({ element: "<Surface sky focus><Login /></Surface>" });
```

`components/shell/__tests__/Surface.test.jsx` checks only the mechanism (every route under the shell declares a `Surface` or redirects, no route uses a column group, the hubs are on the sky), so moving a page never edits it.

### The map the place projects follow

| Place | Exercise | Reading | Library | Chat | Settings |
|---|---|---|---|---|---|
| Practice | **Flashcards (done)**, **Dictation (done)**, **Pronunciation (done)**, **Conjugation (done)**, **Grammar drill (done)**, **Quiz (done)**, **Random quiz (done)**, **Word scramble (done)**, **Missing letter (done)**, **Match pairs (done)**, **Gender snap (done)**, **Speed round (done)**, **Listening challenge (done)**, **Exam exercise (done)**, **Today's review (done)** | **Grammar topic (done)** | **Grammar (done)**, **Grammar library (done)**, **Mini-games (done)**, **Exam prep (done)**, **Exam section (done)** | | |
| Read | **Our notes review (done)** | **News article (done)**, **Lesson (done)**, **Our notes detail (done)**, **Dictionary (done)** | **News (done)**, **Discover (done)**, **Documents (done)**, **Topics (done)**, **Topic detail (done)**, **Our notes (done)** | | |
| Ask | | | **Agents (done)** | **Assistant (done)**, **Agent run (done)** | |
| You | | **Public note (done)** | **Progress (done)**, **Report (done)**, **Mistake journal (done)**, **My notes (done)** | | **Settings (done)**, **note editor (done)** (form parts) |

Login, Register and the not-found page went with the You project and are done (see "Pages outside the shell" above). The dictionary page goes with Read, as a Reading page: one reading sheet around its two tabs, the word or verb as the reading title. The UI kit has a frame for each of the five finished pilots under "Page patterns" (`/practice/srs`, `/news/7`, `/grammar`, `/assistant`, `/settings/profile`); the Assistant frame shows a checked message with its correction and "Not a mistake" under the learner's bubble. The place projects add their pages under "Places", each project in its own file (`kit/places/<project>.js`, joined into `PLACE_SCREENS`, §3.9): the Ask frames are `/agents` and `/agents/tuteur` (a made-up agent with two earlier sessions); Practice's are `/practice/conjugation?verb=parler`, `/practice/quiz/1`, `/grammar/topics/passe-compose-avoir`, `/grammar/library` and `/today/review?id=5`; Read's are `read-lesson` (`/lesson/12`), `read-news` (`/news`), `read-topic` (`/topics/4`) and `read-notes-review` (`/our-notes/review/3`, with Lea, because Our notes are in English); You's are the report, the mistake journal, My notes, a shared note, the note editor, sign-in and the missing page; Practice 2's are the six `practice2-` frames in `kit/places/practice2.js`: the mini-games hub (`/mini-games`, with five hosts, one neutral mark and five last results, Listening not played), Word scramble, Gender snap and Match pairs, Exam prep (`/exam-prep`) and a section (`/exam-prep/CE?level=B1`). Its fixtures (`fixtures/practice2.js`) also answer an exam session's answers, grades and end, so the exam exercise (`/exam-prep/CE/41`, which reads its session from `sessionStorage`) can be shown answered, graded and finished.

### The You pages

- **`YouPanel`** (`components/you/`: `title`, `description`, `note`, `titleId`) is the glass section of the You Library pages that hold more than tiles: a `section` named by its `h2`, with an optional note at its right (it drops under the heading when there is no room) and a line under it, on `YOU_PANEL` (`components/you/styles.js`: `glass rounded-panel px-5 py-5 sm:px-6`). A plain block on the same glass (an overview, a line) uses `YOU_PANEL` itself. Progress (marks, ranking, recent XP), the report (came back, points; its overall lines on `YOU_PANEL`, its four section tiles as glass tiles of one height from `sm`) and the mistake journal (its by-point panel) use them.
- **The mistake journal** (`/progress/mistakes`) shows each mistake as a glass row with chat's `Correction` (the wrong answer struck through, the right one beside it), the question above it when there is one, and quiet chips for its type and whether it is reviewed. A mistake from a chat correction has no question and reads as type Other. The type filter is the header's chips (`LibraryHeader` `filters`); the review filter is `FilterChips surface="sky"` under it.
- **My notes** is a Library page of glass note cards (`components/notes/NoteCard.jsx`, each a link named by its title); the **shared note** is a Reading page (`ReadingSheet`, its markdown through `ReadingMarkdown demoteHeadings`, so a `# heading` in a note is an `h2` under the title, never a second `h1`); the **note editor** is a Settings page of its own (`SETTINGS_PAGE`, groups at `level={2}`: Details, Note, Delete).

## 5. Business rules & invariants

- Theme (light/dark) is the only thing that changes colours. The audience mode changes content only.
- `tokens.json` is the only place token values are edited. The generated `tokens.css` and `paper.tokens.json` are committed so the app and the design-system page work without a build step, and CI fails if they drift.
- The design-system page is a private page owned by the project owner that reads `paper.tokens.json`; it is republished from a Claude Code session after token changes.
- Emoji identity is fixed per content concept (for example Word Scramble, Match Pairs, Gender Snap).

### Phase-0 audit: the "before" picture (2026-11-11)

Kept for reference; these figures describe `main` before the overhaul and will not be re-measured here.

| Metric | Value |
|---|---|
| Arbitrary `text-[Npx]` sizes | 406 uses, 23 distinct values |
| Off-token palette classes | about 180 (`purple` 127, `pink` 27, `amber` 14) in 26 files |
| Hex literals in JSX | 18 (3 files) |
| Emoji used as icons | about 310 |
| Animation class usages | 263; reduced-motion handling: none |
| Full-screen overlays | 12; with dialog semantics: 4 |

## 6. Background jobs

None.

## 7. Dependencies

| Dependency | Use |
|---|---|
| `tailwindcss` 4 and `@tailwindcss/vite` | Utilities and the CSS-first theme |
| `@tailwindcss/typography` | `prose` for Markdown (loaded with `@plugin`) |
| `@radix-ui/react-dialog`, `-switch`, `-tabs`, `-slot` | Behaviour for `Dialog`, `Drawer`, `Switch`, `Tabs`, `Button asChild`. The toast is hand-built in `ToastContext`. |
| Google Fonts | Onest, JetBrains Mono (see T-14) |
| `SkyContext`, `ModeContext` | Runtime sky (phase, weather, theme choice) and `data-mode` |
| `@axe-core/playwright`, `pixelmatch` | The sweep tool (dev only) |

## 8. Known gaps

- **Page-level styles:** many pages still carry hard-coded sizes, palette classes, `dark:` pairs and emoji icons. The aliases keep them on-palette, but they are not on the type scale and are only checked by the sweep. The page redesign removes them; the lint rules of T-3 and T-13 come after.
- **Spinners under reduced motion:** loading spinners (`animate-spin motion-reduce:animate-none`) stop and show a static arc rather than an alternative indicator.
- **One JS chunk:** the app ships a single JavaScript bundle. `Dialog`, `Drawer`, `Tabs` and `Switch` pull in Radix, adding about 15 kB gzip the first time a page imports them. Route-level code splitting (issue #81) should come first, so that cost lands only on pages that use them.
- **Shell phone menu:** for the same reason the phone menu is a hand-built modal dialog (focus trap, Escape, scroll lock, `inert` background) instead of `Drawer`.
- **Fonts:** see T-14.
- **Cahier, small known gaps:**
  - Two adjacent `sheet-hit` links overlap in a 12 px band (§3.10.2).
  - `Cover` and `Label` are used by no page now (sign-in and registration are on `AuthPanel`, Progress on `StatCard`s); only the kit's Cahier gallery shows them.
  - At 320 px the activity names in the recent-XP list on Progress are cut short with an ellipsis.
  - Notes in red pen no longer truncate themselves: a note much longer than about 12 characters would overflow the sheet at 320 px. Today's notes are all short; keep new ones short too.
  - `IconButton` always passes `mono` to an icon component; a component that is not one of the app's icons would receive an unknown prop. A caller can override `aria-hidden` and `role` on an icon through extra props.
  - The icon bounds check (`scripts/icons/bounds.mjs`) does not parse arc flags written without separators (`a5 5 0 011 0`) and refuses arcs with an x-axis rotation; no icon uses either.
  - The leader of a ruled list is lifted 5 px to sit near the text's middle; the learner's own row, when its name is truncated, leaves a small gap between the ellipsis and "(you)"; `Label` logs its fourth-item error twice under React StrictMode (development only).
  - The navigation icons are thinner than the stock icons they replaced (stroke 1.5 against 1.75 or 2); that is the set's weight.
  - On registration, server field errors are joined in one paragraph without field names and in English only (as before). An error body that is not a JSON object (a plain string, a proxy's HTML error page) gets the generic message on registration; sign-in shows a string body only when it is short plain text.
  - The username field on sign-in keeps its autofocus, so the focus ring shows on first view.

#### 3.10.11 The reading styles

Pages that teach by text (a lesson, a grammar topic, a dictionary entry) are built from the reading components (a lesson and a dictionary entry on a page sheet, a grammar topic inside the Reading pattern's `ReadingSheet` on the sky) in `components/ui/Reading.jsx`, all from `index.js`, and the restyled `AudioPlayButton`:

- **`Prose`**: a block of reading text, at most 70ch wide, body size, line height 1.7, in `fg`.
- **`Example`**: `text` (the language being learned, in `accent-strong`, with `lang` set) and `translation` beneath it in `fg-2` at the small size; stacked at every width; no translation, no second line. For a learner of English the English comes first (the page swaps the two and passes `lang="en"`), so a screen reader pronounces each part in its own language.
- **`TranslationToggle`**: a closed `details` whose summary reads "Show the translation" and, once open, "Hide the translation" (never "Show the English"). 44 px high, the kit focus ring.
- **`ReadingMarkdown`**: Markdown with GFM tables, set for a sheet: bold in `accent-strong`, links underlined, lists with `fg-3` markers, code with a hairline border and no fill, headings of any level as one styled `h3` (`demoteHeadings` keeps the levels, one down), and tables as plain `line-soft` row separators with a `line-strong` rule under the header (no zebra, no card). Wide tables scroll inside their own box, never the page.
- **`AudioPlayButton`** (`components/AudioPlayButton.jsx`) was restyled for the sheet: the drawn `PlayIcon` (the `SpinnerIcon` while loading), `fg-2` turning `accent-strong`, the `sheet-hit` 44 px target (narrowed in a conjugation table's rows and, through the chat `Bubble`, under a message) and a 2 px accent focus outline whose 2 px gap is clear on every surface; `tone="on-dark"` is kept for chat bubbles. Its label comes from `reading.listen` and `reading.stopAudio`.

- **`Formula`**: a grammar formula, a `pre` indented with a 2 px `line-strong` rule on its left, mono, `fg`, at most 70ch, not a filled box. It wraps (`whitespace-pre-wrap` and `overflow-wrap:anywhere`) and never scrolls sideways, so a long bracketed token breaks at 320 px instead of being hidden.

 The lesson (vocabulary, grammar rules, reading, practice), the grammar topic (explanation, formula, examples, common mistakes, one drill button) and the dictionary (a kit `Tabs` for Dictionary and Conjugator, an entry or a conjugation table) use only these parts plus the sheet blocks. The lesson and the dictionary are now Reading pattern pages on the sky (see Page patterns): they keep these parts inside a `ReadingSheet`, and a lesson's reading text is a `MarkedText` with its `ReadingTools` (Listen and the translation) in place of `Prose` and `TranslationToggle`. The dictionary uses the real `Tabs` component, which cost about 7.6 KB gzipped of bundle (the allowance was exceeded for that reason; see the stage 2 pull request).

#### 3.10.12 The front page, the postcard and the newsprint tones

**News is a front page** (`components/news/FrontPage.jsx`, used by `pages/News.jsx`). News is now a Library page on the sky (see Page patterns): the `LibraryHeader` holds the h1 "News", the learner's level as its line and the French topic chips, and the front page is a newsprint panel under it (`data-front-page`, a rounded panel with the glass edge, lined up with the header). Inside, a masthead "Le Journal de Lingaru" (a `p lang="fr"`, no longer a heading; Instrument Serif, 38 px, 56 px from `sm`, fixed French) over a 4 px `fg` rule; a line with today's date in French and a quiet "New article" button (it generates; the call is unchanged); then the stories. Its loading, error and empty states are `PageState` inside the panel. The first story is the lead (34 px serif, 44 px from `md`, with its summary and reading time); the next three form a side column (from `lg`, beside the lead behind a hairline rule; below it on narrower screens); any more are set in two columns from `sm` under a hairline rule. A story already read ("seen") has its title in `fg-3`. One article has no side column. A magazine article (written by AI, not news) has "Background" ("Article de fond", from the locale files) after its topic, in the same small `fg-3` line. Topic words ("Politique", "Sport", and so on) are French in every interface language, like the date.

**The topic filters are the Library header's chips**, on the sky: a `role="group"` named by `news.filtersLabel`, buttons with `aria-pressed`, each label `lang="fr"` (the filter option's `lang`). The front page has no filters of its own.

**The newsprint tones** are the third set of fixed colours, declared once as `--newsprint` (the paper) and `--newsprint-line` (hairline rules, decoration only) in `index.css`. Light `#EFE8D6` and `#CBC2AA`; dark `#1C1F26` and `#353A46`, which suits the blue-black canvas. Newsprint is paper, so it has its own tone by day and by night (unlike the notebook covers). Contrast on newsprint: light `fg` 14.06, `fg-2` 7.67, `fg-3` 5.02; dark `fg` 13.46, `fg-2` 8.40, `fg-3` 5.29. Text on newsprint is only `fg`, `fg-2`, `fg-3`, `err` for an error line, and `pen` for the link to today's session ("dans ta séance du jour"); `accent` is only the focus ring there. The contrast gate (`scripts/tokens/contrast.test.mjs`) checks all five text colours, `fg`, `fg-2`, `fg-3`, `err` and `pen`, on both newsprint tones at 4.5:1.

**An article** (`pages/NewsArticle.jsx`, route `news/:id`) was a Cahier sheet; it is now a Reading pattern page on the sky (see Page patterns), and this describes its old Cahier form, kept for the pieces that carried over: a back link ("Back to news"), the title with its level in red pen, the paper's name and date in red pen beside it, the summary, the source link, the article text with a listen button and a "Show the translation" toggle, then "Learn from this article" with `Tabs` for Vocabulary, Expressions and Grammar (each with a count). The three tabs wrap onto more lines at 320 px rather than scrolling sideways. The old topic chip is gone. The news generator writes French examples only, so for a learner of English the French example shows as a quiet translation line (`fg-2`, `lang="fr"`) under the English headword and its translation.

**Discover is a set of postcards.** `Postcard` (`components/ui/Postcard.jsx`) is a flat `sheet` card with a 1 px `line` border and a small radius: no shadow, no texture, and no lines on the paper (the owner rejected index cards for their ruled lines, so a postcard has no address lines either). The front holds the `title` (serif) and `summary`, a hairline vertical divider and the **stamp**: a dashed frame in `pen` with a short French word in serif italic (Mot, Grammaire, Culture; fixed French, 16 px so it stays readable), named for screen readers by `stampLabel` in the interface language. No stamp, no divider. A card already opened shows the teacher's "Vu" under the stamp (`seenLabel`), replacing the old "Seen" badge. One "More details" button turns the card over in place (`expanded`, `aria-expanded`): the back replaces the summary under the title at the card's full width and the button reads "Back to the front"; nothing animates. Cards in a row are equal height with the button at the bottom; one column below `md`, two from `md`. The "+3 XP" chip was removed (the XP is still awarded when a card is first opened). The backs use the reading parts of §3.10.11: `Prose` for long French text, `Example` for sentences, `ReadingMarkdown` and `Formula` for grammar, `TranslationToggle` for a translation.
