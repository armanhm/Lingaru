# Frontend Design System

> How Lingaru's look is built and how to use it: the "Paper" base (one token source, semantic Tailwind utilities, the `components/ui/` library), the "Cahier" notebook identity on top of it (the sheet on the desk, marks, the cover, the app's own icons), the dev gallery, and how to change a token and republish the design-system page. Audience: anyone writing frontend code.

**Code:** `frontend/src/design/tokens.json`, `frontend/scripts/tokens/`, `frontend/src/index.css`, `frontend/src/components/ui/`, `frontend/src/components/icons/`, `frontend/src/lib/{marks,frenchDate,activityLabel}.js`, `frontend/scripts/icons/`, `frontend/src/components/{Layout,ColumnPage}.jsx`, `frontend/src/App.jsx` (route table), `frontend/src/pages/dev/`, `frontend/src/contexts/{ThemeContext,ModeContext}.jsx` · **Spec:** [specs/design-system.md](../specs/design-system.md) · **Related:** [Frontend Architecture](Frontend-Architecture.md), [Testing and CI](Testing-and-CI.md)

## Overview

```mermaid
flowchart TD
  TJ[src/design/tokens.json<br/>the only place to edit] -->|npm run tokens| TC[src/design/tokens.css<br/>generated]
  TJ -->|npm run tokens| PT[design/paper.tokens.json<br/>generated]
  TC --> IC[src/index.css<br/>@import + legacy classes + base]
  IC --> U[Utilities: bg-canvas text-fg-2 border-line text-h1 ...]
  TH[ThemeContext toggles html.dark] --> TC
  U --> UI[components/ui/*]
  UI --> P[Pages and Layout]
  PT --> DP[Design-system page<br/>private to the owner]
```

The look is calm and warm: a paper-coloured canvas, flat bordered cards, one blue accent, serif headings. On top of that, **Cahier** makes a working page one clean sheet of paper lying on the canvas, with a pale margin line and notes in red pen (see [Cahier: the notebook](#cahier-the-notebook)). By night the whole app is a neutral blue-black. There are three ideas to hold on to:

1. **Roles, not shades.** Colours are named by what they do (`canvas`, `card`, `fg`, `accent`, `err`), and they flip between light and dark on their own.
2. **One palette for every mode.** The audience modes (general, exam, agentic) change content, never colours.
3. **Depth from borders.** Cards are flat with a `border-line`; only overlays (dialogs, drawers, toasts, the user menu) carry the one soft shadow.

## Key concepts

| Term | Meaning |
|---|---|
| **Theme** | Light or dark. Class-based: `ThemeContext` toggles `html.dark` and saves it; an inline script in `index.html` applies it before first paint. |
| **Role token** | A semantic colour such as `canvas` or `fg-2`. `tokens.json` holds a light and a dark value; `--pp-*` CSS variables switch with `.dark`; Tailwind exposes them as `bg-canvas`, `text-fg-2` and so on. |
| **Ramp** | A 50-950 scale (`surface`, `accent`, `ok`, `err`, `warn`) generated from `tokens.json`. Used for old markup and rare fills. |
| **Alias** | An old palette name (`primary`, `purple`, `pink`, `danger`, ...) pointing at a Paper ramp, so unmigrated pages stay on-palette. Do not use in new code. |
| **Gallery** | The dev-only page `/dev/ui` that shows every component. |
| **Cahier** | The identity added to Paper: the French school notebook. A sheet on the desk, notes in red pen, a label, red-pen marks, a cover and pen-line icons. |
| **Sheet** | A page drawn as one clean sheet of paper centred on the canvas: at most 760 px wide, a 1 px border, 6 px corners, a pale margin line 30 px in (14 px on phones). No ruling and no line grid. |
| **Pen** | The one red, the teacher's pen: notes beside headings and rows, marks, "à revoir" underlines. Never a button or decoration. |

## How it works

### Using tokens

Use role utilities. They already handle dark mode, so write no `dark:` variant next to them.

| Need | Utility |
|---|---|
| Page background | `bg-canvas` |
| Card, panel, input background | `bg-card` |
| Borders | `border-line` (default), `border-line-soft` (inside cards), `border-line-strong` (input outlines) |
| Text | `text-fg` (primary), `text-fg-2` (secondary), `text-fg-3` (hints, captions) |
| Links, primary actions, focus ring | `text-accent`, `bg-accent` with `text-on-accent`, hover `bg-accent-strong` |
| Success / error / warning | `text-ok` `bg-ok-bg` `border-ok-line`; `text-err` `bg-err-bg`; `text-warn` `bg-warn-bg` |

Light and dark values are listed in the [spec](../specs/design-system.md) (section 3.1); the source is `frontend/src/design/tokens.json`.

Type utilities (size and line-height set together):

| Utility | Use |
|---|---|
| `text-display`, `text-h1`, `text-h2`, `text-h3` | Serif headings (Instrument Serif, weight 400; `font-bold` has no effect) |
| `text-h4` | Inter 600, small headings |
| `text-body-lg`, `text-body`, `text-small`, `text-caption` | Inter text, 17 / 16 / 14 / 13 px |
| `text-eyebrow uppercase` | Small uppercase labels |

Other rules: no arbitrary sizes such as `text-[13px]`; no gradients; no emoji in chrome (icons come from `components/icons/`, which are `aria-hidden` unless given a `title`); interactive things are at least 44 px; use `rounded-xl` for controls and `rounded-2xl` for cards; spacing is the 4 px Tailwind scale; transitions are `duration-150 ease-out` with `motion-reduce:` variants for anything that moves.

Focus ring, if you build a custom control: `focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas`. Inside a scroll container that clips, use `focus-visible:ring-inset` and drop the offset.

### Using components

Import from the index:

```jsx
import { Button, IconButton, Card, Field, Input, Dialog, Badge } from "../components/ui";
```

Two helpers are imported from their own files: `ComingSoonBadge` and `LearningLanguageFlag`. The icons are imported from `components/icons`. The Cahier blocks (`Sheet`, `Label`, `Mark`, `RuledList`, `Cover`, ...) are in the index too; see [Cahier: the notebook](#cahier-the-notebook).

| Component | Key props | Notes |
|---|---|---|
| `Button` | `variant` (`primary`, `secondary`, `quiet`, `danger`), `size` (`sm`, `md`, `lg`), `loading`, `iconLeft`, `iconRight`, `asChild` | `type` defaults to `"button"`. `asChild` renders its child (for example a router `Link`) with the button classes; icons and the spinner are not supported there. |
| `IconButton` | `label` (required), `icon`, `variant` (`quiet`, `secondary`, `primary`, `danger`), `size` | `icon` is an element or one of the app's icon components (drawn `mono`, in the button's colour). |
| `Input`, `Textarea`, `Select` | native props; `Textarea` has `size="lg"`; `Select` takes `wrapperClassName` | 44 px tall, 16 px text. |
| `Checkbox`, `Switch` | native props; `label` (both); `Switch` has `checked`, `onCheckedChange` | The Checkbox wrapper is a `<label>`, so a tap anywhere in its 44 px box toggles it. Inside a `Field`, leave out `label`. |
| `Field` | `label`, `hint`, `error`, `id` | One child. Adds `id`, `aria-describedby` and `aria-invalid` to it. |
| `Card` | `padding` (`none`, `md`, `lg`), `as`, `interactive` | `interactive` needs `as="button"` or `as="a"`. |
| `Badge` | `tone` (`neutral`, `accent`, `ok`, `err`, `warn`) | |
| `Dialog` | `open`, `onOpenChange`, `title`, `description`, `footer`, `closeLabel` (default: translated `common.close`) | `title` is required for accessibility. |
| `Drawer` | `open`, `onOpenChange`, `title`, `description`, `side` (`bottom`, `right`), `closeLabel` | |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Radix tabs props (`defaultValue`, `value`, ...) | |
| `ProgressBar` | `value` (0 to 1), `label` | |
| `SegmentedProgress` | `segments` (`[{ weight, value }]`), `label` | |
| `FeedbackPanel` | `state` (`correct`, `nearly`, `wrong`), `title`, `action`, `announceKey` | Pass the question id as `announceKey` if one panel stays mounted across questions. |
| `EmptyState` | `icon`, `title`, `subtitle`, `action`, `tone` | `icon` is an icon component (default `InboxIcon`), an element or an emoji string. On the `success`, `info` and `warn` tones an icon component is drawn `mono` (all in the tone's colour, no red stroke); on `neutral` it keeps its red stroke. |
| `PageHeader` | `eyebrow`, `title`, `subtitle`, `backTo`, `backLabel`, `actions`, `icon` | The legacy `gradient` prop is ignored. |
| `TriumphHero`, `Confetti`, `Skeleton`, `SkeletonText`, `SkeletonCard`, `SkeletonCircle`, `SkeletonGrid` | see the files | Carried over from before, restyled. |
| `cx` | class strings | Joins class names, skipping falsy values. |

Examples:

```jsx
<Field label="Email" hint="We never share it." error={errors.email}>
  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
</Field>

<Button loading={saving} iconLeft={<PlusIcon mono size={16} />} onClick={save}>
  Save
</Button>

<Button asChild variant="secondary"><Link to="/settings">Settings</Link></Button>

<Dialog
  open={open}
  onOpenChange={setOpen}
  title="Delete this note?"
  description="This cannot be undone."
  footer={
    <>
      <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="danger" onClick={remove}>Delete</Button>
    </>
  }
/>

<FeedbackPanel state="wrong" title="Not quite" announceKey={question.id}
  action={<Button size="sm" onClick={next}>Continue</Button>}>
  The answer was "est".
</FeedbackPanel>
```

Toasts come from `ToastContext`: `const { showToast } = useToast(); showToast("Saved", "success")`. Types are `success`, `error`, `warn` (or `warning`) and `info`; the third argument is the duration in ms.

Cost note: `Dialog`, `Drawer`, `Tabs` and `Switch` use Radix and add about 15 kB gzip to the (single) JS bundle the first time a page imports them. Prefer them where an accessible overlay or control is needed, but expect route code-splitting (issue #81) to land first.

### Cahier: the notebook

Cahier is the app's identity on top of Paper: the French school notebook. A working page is one clean sheet of paper on the desk, with a pale margin line and small notes in red pen beside what they belong to; sign-in is the notebook's cover; icons are one pen line in ink blue, and a learner's marks are written by a red-pen teacher. Today Progress, sign-in, registration and all the learning pages are Cahier; the other pages follow in families. The rules (colours, geometry, what is allowed) are in the [spec](../specs/design-system.md#310-cahier-the-notebook); this is how to build with it.

Two rules to remember:

- **Red is the teacher's pen only.** `text-pen`, `stroke-pen`, `fill-pen` exist for notes, marks and "à revoir" underlines. Never a button, a navigation state or decoration; wrong answers keep `err`. `pencil` and `margin` are never text.
- **A sheet is a page, not a grid.** There is no ruling and no 32 px rhythm (both were removed on 30 November 2026, after the owner found the ruled lines hard to concentrate on). Use ordinary spacing: `SheetGap` between sections, the blocks' own spacing inside them.

New role utilities: `bg-sheet` (the sheet; use `ring-offset-sheet` for a focus ring on it), `border-margin` (the pale margin line), `text-pen`, `stroke-pen`, `fill-pen`, `stroke-pencil`, `border-pencil`. The `rule` and `rule-soft` roles are gone.

#### Making a page a sheet

1. In `frontend/src/App.jsx`, declare its route outside the `<Route element={<ColumnPage />}>` group, next to `progress`, `topics/:id`, `grammar/library`, `lesson/:id`, `grammar/topics/:slug`, `dictionary` and `news/:id`. Routes inside that group keep the centred `max-w-7xl` column; a route outside it is rendered edge to edge. Each route is decided where it is declared: a route with a parameter (`topics/:id`) moves the same way, and a child path is a separate route (`progress` is a sheet, `progress/mistakes` stays in the column). The router matches without case and ignores a trailing slash.
2. Make the page render a `Sheet` as its root. The `Sheet` draws the canvas and the sheet on it; put the content inside.

```jsx
import { Sheet, SheetLine, SheetBlock, SheetTitle, SheetHeading, SheetGap, MarginNote, Label, RuledList } from "../components/ui";

export default function Example() {
  return (
    <Sheet>
      <SheetLine note={<MarginNote lang="fr" full="dim. 29 nov." short="29 nov." />}>Camille's notebook</SheetLine>
      <SheetTitle>Progress</SheetTitle>
      <SheetBlock>
        <Label items={[{ caption: "Experience", value: "1 240 XP", detail: "90 this week" }]} />
      </SheetBlock>
      <SheetGap />
      <SheetHeading note="all time">Ranking</SheetHeading>
      <RuledList rows={[{ rank: 1, name: "Camille", value: "2 340 XP" }]} label="Ranking" selfLabel="you" />
    </Sheet>
  );
}
```

Spacing: `SheetTitle` and `SheetHeading` carry their own space below (28 px and 12 px); put `<SheetGap />` (40 px, 32 px below `md`) between two sections; anything else is ordinary Tailwind spacing on the block (`<SheetBlock className="mt-4">`). A short page still shows a full sheet: it fills the area less the space around it. On phones the sheet fills the width less an 8 px gutter. Check the page at 320 px: nothing may scroll sideways.

**The neutral dark theme.** Since 30 November 2026 the dark theme of the whole app is a blue-black family with no brown or yellow tint (the owner found the warm dark "yellowish"). The light theme did not change. The main dark values: canvas `#14161B`; card and sheet `#1B1E25`; line `#2A2E38`, line-soft `#22252D`, line-strong `#6E7587`; text `#E6E8EE`, `#B4B9C6`, `#8C92A1`; margin `#5A3A3C`; pencil `#6B7180`. The dark end of the `surface` ramp (700 to 950) holds the same values, so old pages that use `dark:bg-surface-900` and friends match. Every value and contrast ratio is in the [spec](../specs/design-system.md#31-semantic-roles).

#### The building blocks

All are exported from `components/ui` (the language pill and the icons are imported from their own files).

| Component | Props | Use |
|---|---|---|
| `Sheet` | `className` (applied to the sheet) | The canvas, filling the content area, with one sheet centred on it: `sheet` colour, 1 px `line` border, 6 px corners, no shadow, at most 760 px wide, a pale `margin` line 30 px in (14 px below `md`), content starting to its right. |
| `SheetLine` | `note`, `as` (default `div`), `className` | A line of text. `note` sits after it on the same baseline, in red pen; the text truncates before the note does. Use `as="li"` inside a list. |
| `SheetBlock` | `className` | Non-text content (a `Label`, a row of `Mark`s). |
| `SheetTitle` | `note`, `ref`, children | The page's `h1`: 40 px serif (34 px below `md`) in `accent-strong`, with 28 px below it. A long title wraps onto more lines (mid-word if it must) and its `note` drops beneath it. `tabIndex="-1"`, so a page can move focus to it through `ref` (after a retry). |
| `SheetHeading` | `note`, `level` (default 2), children | A section heading: 25 px serif, 12 px above its content; it wraps like `SheetTitle` (also mid-word) instead of being cut off. The `note` ("2 of 10", "all time") sits beside it, outside the heading element. |
| `SheetGap` | none | The space between two sections, hidden from assistive technology. |
| `MarginNote` | `full`, `short`, `lang`, `srText` | A note in red pen (serif italic, one line): pass it as `note`, or put it at the start of a line ("à revoir"). `short` below `md`, `full` from `md`; `lang="fr"` for the notebook's French words; with `srText`, assistive technology reads `srText` instead of the visible note. Keep `full` to about 12 characters and `short` to about 6. |
| `SHEET_FOCUS` | (a class string) | The focus ring for a link or button on a sheet: 2 px accent, 2 px away, the gap in `sheet`. |
| `Label` | `items`: 1 to 3 of `{ caption, value, detail?, shortCaption?, shortValue?, fit? }` | The 96 px sticker. The detail is dropped below `md`, where `shortCaption` and `shortValue` replace the caption and value. Set `fit` on a column whose value must never be cut (a level name). Place it in a `SheetBlock`. |
| `Mark` | `word`, `name`, `detail`, `earned` | A teacher's mark, 128 px tall. Earned: red loop around `word`. Not earned: dashed pencil circle, no word. Put marks in a grid inside a `SheetBlock`. |
| `RuledList` | `rows`: `{ rank?, name, value, isSelf?, key? }`, `label`, `selfLabel` | A ranking or any name and value list, one 36 px row per entry: the rank (or a date) in red pen at the start, in one column shared by every row, then the name, a dotted leader, the value. `selfLabel` ("you") adds a text cue to the learner's own row. Give `key` when rank and name can repeat. Place it directly on the `Sheet`. |
| `ShortOnPhone` | `full`, `short` | Renders `short` below `md` and `full` from `md`; only the visible one is read. |
| `Cover` | `title` (default "Lingaru"), `tagline`, `documentTitle`, `error`, `errorKey`, `footer`, children | The notebook cover for pages before sign-in; it is the page's `main` and its `h1`. Change `errorKey` (a counter) on every failed submit to re-announce the error and focus the first invalid field. |
| `CoverField` | `id`, `label`, `invalid`, `describedBy`, input props | A field written on a line. Pass `describedBy={COVER_ERROR_ID}` when invalid. |
| `CoverButton`, `CoverLink` | `CoverButton`: button props (`type` defaults to `submit`). `CoverLink`: router `Link` props and `block` | The label's main action and its link. |
| `Prose` | children | A block of reading text, at most 70ch wide, line height 1.7. |
| `Example` | `text`, `translation?`, `lang` | A sentence in the language being learned (ink-blue, with `lang`) and its translation beneath in `fg-2`. No translation, no second line. |
| `TranslationToggle` | children | A closed `details`: "Show the translation" opens it, "Hide the translation" closes it. |
| `ReadingMarkdown` | children (a string) | Markdown with GFM tables set for a sheet: plain tables with hairline row lines, a quote with a left rule, no fills. |
| `Postcard` | `title`, `summary`, `stamp`, `stampLabel`, `seenLabel`, `back`, `expanded`, `onToggle` | A flat postcard for Discover: title and summary, a hairline divider and a red dashed stamp, a "Vu" mark when already opened, one button that turns it over in place. No shadow, no lines on the paper. |
| `Formula` | children | A grammar formula: indented, a 2 px rule on its left, mono. It wraps at any width and never scrolls sideways. |
| `NotebookCover` | `to`, `title`, `subtitle?`, `meta`, `done`, `total`, `colorKey`, `unit` (`lessons` or `topics`) | One notebook seen from the front, a single link. A 3:4 cover in its colour with a spine and stitch, the cream label holding the title (three lines) and subtitle, `meta` beneath it ("3 lessons"). Progress is red pen on the label: "2/3" once started, "Vu" when finished, nothing before. No shadow. |
| `Shelf` | `label`, children (covers) | A list of covers on the canvas. The count across follows the shelf's own width: 2 below 512 px, 3, 4 from 672 px, 5 from 896 px, 6 from 1024 px. |
| `LearningLanguageFlag` (from `ui/LearningLanguageFlag`) | `language` | The pill with the language code ("FR"); its accessible name is "Currently learning French". |

A link or button in a line of text still needs a 44 px target: add the class `sheet-hit` (an invisible 44 by 44 px area centred on it, no layout change). Do not put it on an element with `overflow-hidden` or `truncate`; two adjacent `sheet-hit` links overlap in a 12 px band; a link that wraps gets one hit box.

```jsx
{/* The "à revoir" line of Progress: a note in pen, then an underlined link. */}
<SheetLine className="flex items-baseline gap-x-3">
  <MarginNote lang="fr" full="à revoir" />
  <Link to="/progress/mistakes" className={`sheet-hit text-fg underline decoration-pen underline-offset-[5px] ${SHEET_FOCUS}`}>
    {t("progress.mistakes.waiting", { count, n: spell(count) })}
  </Link>
</SheetLine>

<RuledList
  label={t("progress.ranking.listLabel")}
  selfLabel={t("progress.ranking.you")}
  rows={[
    { rank: 1, name: "Camille", value: "2 340 XP" },
    { rank: 2, name: "Arman", value: "1 240 XP", isSelf: true },
  ]}
/>

<Mark word="20/20" name="Perfect score" detail="Earned 21 Nov." earned />
<Mark name="Week warrior" detail="4 of 7 days" earned={false} />
```

The cover, on a page of its own:

```jsx
<Cover
  tagline={t("auth.tagline")}
  documentTitle={t("auth.signInPageTitle")}
  error={error}
  errorKey={failedSubmits}
  footer={<CoverLink to="/register">{t("auth.newHere")}</CoverLink>}
>
  <form onSubmit={submit}>
    <CoverField id="username" label={t("auth.username")} invalid={!!error} describedBy={error ? COVER_ERROR_ID : undefined} />
    <CoverButton>{t("auth.openNotebook")}</CoverButton>
  </form>
</Cover>
```

The cover and its label are fixed colours (`--cover-*` in `index.css`), the same by day and by night; from `md` up it is a notebook lying on the canvas, below `md` it fills the screen and the label is up to 360 px wide.

#### The shelf, the cover colours and the level filters

A browsing page (Topics, the grammar hub) is a `Shelf` of `NotebookCover`s on the canvas, outside a sheet. Give each cover `colorKey={coverColor(id)}` from `frontend/src/lib/coverColor.js`: the same id always gets the same colour, neighbouring ids differ, and a value that is not a number gets the first colour.

```jsx
import { Shelf, NotebookCover } from "../components/ui";
import { coverColor } from "../lib/coverColor";

<Shelf label={t("topics.shelfLabel")}>
  {topics.map((topic) => (
    <NotebookCover key={topic.id} to={`/topics/${topic.id}`} title={topic.title}
      meta={t("topics.lessonCount", { count: topic.lesson_count })}
      done={topic.completed_lessons} total={topic.lesson_count}
      colorKey={coverColor(topic.id)} />
  ))}
</Shelf>
```

- **The six cover colours are fixed.** They are declared once as `--nb-navy`, `--nb-forest`, `--nb-brick`, `--nb-slate`, `--nb-plum` and `--nb-ochre` (each with a `-spine` variable) in `index.css`, are the same by day and by night, and are used only through the `COVER` and `SPINE` class maps exported from `lib/coverColor.js`. To add a colour: add the two variables, add the key to `COVER_COLORS` and one line to each map (written in full, so Tailwind sees the class), and check the cream label and meta text still pass contrast on it.
- **Progress sits on the cream label in red pen**, not on the cover, because red on the dark covers cannot reach 4.5:1. A topic not yet started shows its lesson count ("3 lessons") as `meta`; once started the label shows "2/3"; when finished it shows "Vu" (French, never translated).
- **Level filters are a filter group, not tabs.** The chips that pick a level are plain buttons inside a `role="group"` with an `aria-label`, each with `aria-pressed` and at least 44 px high. They filter one list and do not switch panels, so `Tabs` is not used (it would also add to the bundle).
- **Long titles wrap** in `SheetTitle`, and the `note` drops beneath. The `ComingSoonBadge` pill was restyled on every page that uses it, not only the learning pages.

#### The reading styles

A lesson, a grammar topic and a dictionary entry are sheets built from `Prose`, `Example`, `TranslationToggle`, `ReadingMarkdown` and `Formula` (all from `components/ui`), with `AudioPlayButton` for sound.

```jsx
<SheetHeading level={3}>{rule.title}</SheetHeading>
<ReadingMarkdown>{rule.explanation}</ReadingMarkdown>
<Example text={ex.french} translation={ex.english} lang="fr" />
<TranslationToggle><p>{reading.english}</p></TranslationToggle>
```

- **The language being learned comes first.** The sentence is the `Example`'s `text` with `lang` set; the translation is beneath, never above. For a learner of English the page swaps the two (it reads `user.target_language`) and passes `lang="en"`, so screen readers use the right voice. The toggle says "Show the translation", never "Show the English".
- **No fills.** A formula is a `Formula` (an indented block with a 2 px left rule that wraps, never scrolls sideways); tables are plain with hairline row lines; code has a hairline border.
- **`AudioPlayButton`** now uses the drawn Play icon and the sheet focus ring and 44 px target (`sheet-hit`); it takes `size` (`xs`, `sm`, `md`) and `tone="on-dark"` for chat bubbles.
- **The dictionary uses the real `Tabs`** (Dictionary and Conjugator are two panels), which added about 7.6 KB gzipped to the bundle. Use `Tabs` for panels and the filter group (above) for filters.

#### The front page, the postcard and the newsprint tones

News (`pages/News.jsx`, built from `components/news/FrontPage.jsx`) is a front page on newsprint, in the page column: the masthead "Le Journal de Lingaru", a French date and the level, topic filters, a lead story, a side column of up to three, and the rest in two columns. Discover (`pages/Discover.jsx`) is a grid of `Postcard`s, one column on phones and two from `md`. The full rules are in the [spec](../specs/design-system.md#31012-the-front-page-the-postcard-and-the-newsprint-tones).

```jsx
<FrontPage date={new Date()} level="B1" filters={{ items: NEWS_TOPICS, active, onSelect }}
  articles={articles} onGenerate={generate} generating={busy} />

<Postcard title="un reportage" summary="report" stamp="Mot" stampLabel={t("discover.stamp.word")}
  seenLabel={card.interacted ? t("discover.seen") : undefined}
  back={<Example text={card.example} lang="fr" />} expanded={open} onToggle={() => setOpen(!open)} />
```

- **The newsprint tones are the third set of fixed colours**, `--newsprint` and `--newsprint-line` in `index.css`: warm `#EFE8D6` by day, `#1C1F26` by night. Use only `fg`, `fg-2`, `fg-3` or `accent` text on them (5.0:1 or more on both); the rule colour is decoration. Use them only for the front page.
- **The filters look like tabs but are filter buttons** (`role="group"`, `aria-pressed`), like the level chips above.
- **A postcard has no address lines and no shadow**, and its stamp is a short French word in a red dashed frame, named for screen readers by `stampLabel`. "Vu" marks a card already opened.
- **An article is a sheet** with a kit `Tabs` for Vocabulary, Expressions and Grammar; the tabs wrap at 320 px. For a learner of English the French-only examples show as a quiet translation line, because the news generator writes French examples only.

#### Icons

The app's own icons are in `frontend/src/components/icons/`: 38 of them, listed by group in `index.js` (navigation, controls, states). The six learning icons (`VocabularyIcon`, `TextIcon`, `VideoIcon`, `PracticeIcon`, `PlayIcon`, `CheckIcon`) replaced emoji on the learning pages. Use them like components:

```jsx
import { SearchIcon, ProgressIcon } from "../components/icons";

<SearchIcon size={20} className="text-accent" />          // decorative: aria-hidden
<ProgressIcon title="Progress" />                          // an image named "Progress"
<Button iconLeft={<PlusIcon mono size={16} />}>New note</Button>   // single colour on a filled control
```

Props: `size` (px, default 20), `className`, `title`, `mono`; other props go to the svg. The colour is `currentColor`, so set it with a text utility (`text-accent` in navigation and on sheets). The one red stroke of an icon is drawn in `pen`; `mono` draws it in `currentColor` too, which is what a button with white text, or a disabled control, needs. `IconButton` takes an icon component as `icon` and draws it `mono`.

**To add an icon:**

1. In `frontend/src/components/icons/defs.js`, add a named export: an array of nodes `[tag, attributes]` on the 24 by 24 grid, with a one-line comment saying what it draws. Allowed tags are `path`, `circle`, `rect` and `line`. Set no `stroke`, `strokeWidth` or `fill` on a node. Mark the one node that is red with `pen: true`, and a filled dot (a circle of radius at most 1.5) with `dot: true`. Write numbers without trailing zeros (`1.5`, not `1.50`).
2. In `index.js`, export the component: `export const ThingIcon = /* @__PURE__ */ createIcon("ThingIcon", d.thing);`, in the group (navigation, controls, states) it belongs to. Keep the `/* @__PURE__ */` comment so the build drops an icon nothing imports.
3. Run `npm run test:unit` and `npm test`. The rule tests (`scripts/icons/icons.test.mjs`) check, for every drawing: 1 to 6 nodes; only the four tags; at most one `pen` node; no own stroke colour or width; no fill except a `dot` that is a circle of radius at most 1.5; rectangles with corner radius at most 1.5 (or a capsule); every point between 1 and 23 (`bounds.mjs` computes the extent of paths and arcs); numbers without trailing zeros; and exactly 38 drawings, so **change that count in `icons.test.mjs` and in `icons.test.jsx`** when you add one. `components/icons/icons.test.jsx` checks that every drawing has exactly one component named after it.
4. Look at it in the gallery (`/dev/ui`, the icon sheet) in light and dark, next to its neighbours: the weight and the padding should match.

#### Marks: adding or renaming one

A mark is chosen by the badge's rule, never by its English name.

1. **A new badge in the backend** (a `Badge` row with `criteria_type` and `criteria_value`). The evaluation is in `backend/apps/gamification/services.py`: a new `criteria_type` must be added to `_KNOWN_CRITERIA` and given a branch in `_compute_current_value` (the learner's current number for that rule), or it evaluates to 0 and is never awarded. The rule key is `<criteria_type>_<criteria_value>`, for example `streak_days_100`.
2. **The word.** Add it to the `WORDS` table in `frontend/src/lib/marks.js`: what a French teacher would write ("Vu", "TB", "7 j.", "20/20"), short (a word longer than three characters is drawn smaller). Without an entry the mark says "Vu". Add the case to `frontend/src/lib/marks.test.js`. This word is never translated.
3. **The name, in both locale files**, `frontend/src/locales/en.json` and `fr.json`: `gamification.badges.<rule key>`. It must be **at most 13 characters** in both languages, so it is never cut at 390 px; `frontend/src/lib/markNames.test.js` fails when a name is longer (13 is what fits a mark's cell at 390 px, measured in a browser). If the rule type is new, also add `gamification.badgeProgress.<criteria_type>_one` and `_other` ("{{current}} of {{total}} days"), which say how far along an unearned mark is.
4. **Renaming** is only a change to the locale string (keep the 13-character limit); the word and the rule key do not change.

#### The notebook's fixed French vocabulary

These words are the app's identity, not part of the lesson. They are the same for everyone, whatever language is being learned and whatever the interface language is, and they never go through the locale files:

- "à revoir" (the note in red pen that points at something to review);
- the words inside marks: Vu, 50, 20/20, 7 j., 30 j., B, TB, Oral, A, E;
- the short French margin dates ("dim. 29 nov.", "29 nov."), made by `marginDate()` in `frontend/src/lib/frenchDate.js`, which always formats as `fr-FR` (`{ short: true }` drops the weekday for phones). Mark the note `lang="fr"` when it sits in an English page.

Everything else on a Cahier page (titles, captions, names of levels, badges and activities, error messages) comes from the locale files in English and French. Names that arrive from the backend are translated by a stable key: levels by number (`gamification.levels.<n>`), badges by rule (above), activities by `activity_type` through `activityLabel()` in `frontend/src/lib/activityLabel.js` (the exact key first, then the longest whole-word prefix, so `exam_CO_mock` finds `exam_co`; the server's own label only for a type nobody knows).

What the API gives the page: the stats carry `next_level` and `xp_to_next_level` (both null at the top level), unearned badges carry `current_value`, earned badges carry `criteria_type` and `criteria_value`, and the leaderboard is ordered by XP then user id (see [Gamification](Gamification.md)). The stored `level` can lag behind `total_xp`, so the Progress label derives the current level from `next_level` (`next_level - 1`, or the top level when it is null).

### The shell

`components/Layout.jsx` is the app shell: sidebar on desktop (collapsible to an icon rail, with a collapsible "Practice" section), a header and a modal menu on phones, a skip link, and a user menu with the dark-mode switch. Its icons are the app's own, in `accent`, and the language being learned is a small pill ("FR") next to the wordmark. It renders the page directly in its `main`; a route declared outside the `ColumnPage` layout route in `App.jsx` is edge to edge, every other route sits in the centred column. The phone menu is hand-built (focus trap, Escape, scroll lock, `inert` app behind it), not a `Drawer`. Details: spec section 3.6.

### Changing a token

1. Edit `frontend/src/design/tokens.json` (roles, ramps, type, radius, spacing, motion, contrast pairs).
2. Run `cd frontend && npm run tokens`. It rewrites `src/design/tokens.css` and `design/paper.tokens.json`.
3. Commit all three files.
4. Run `npm run test:unit`: the contrast tests fail if a role pair drops below 4.5:1 (3:1 for borders).
5. Republish the design-system page (below).

Never hand-edit `src/design/tokens.css` or `design/paper.tokens.json`: both are generated, and CI runs `npm run tokens -- --check`, which fails when they differ from what `tokens.json` produces. A role's colour may change shade to pass contrast, but not its job.

### The dev gallery

Open `http://localhost:5173/dev/ui` (or whatever port `npm run dev` prints). It shows every component in every state, with a light and a dark column side by side, plus dialogs, drawers and toasts. Hover and focus are live, so tab through it to check the focus ring.

It is registered in `App.jsx` only when `import.meta.env.DEV` is true and loaded lazily, so it does not exist in production builds. `npm run check:build` (run after `npm run build`, and in CI) fails if the marker `data-ui-gallery` appears in `dist/assets/*.js`. It also shows the Cahier kit: a sheet with a note beside a line, the title, a section heading with its note, a link with the sheet's focus ring, the label, marks and a ruled list (`GalleryCahier.jsx`), the icon sheet with all 38 icons under their export names and a row in the `mono` form (`GalleryIcons.jsx`), the real `Cover` at half size, and the language pill. When you add a component, add it to the matching section in `src/pages/dev/` (`GallerySections.jsx`, `GalleryForms.jsx`, `GalleryOverlays.jsx`, `GalleryCahier.jsx`, `GalleryIcons.jsx`); a new icon appears in the icon sheet by itself.

### The design-system page

The Lingaru Paper design-system page (private to the owner) shows the tokens and reference previews of the components. It reads `frontend/design/paper.tokens.json`, published as its `tokens.json`, so the colours, type, spacing and radius it shows always come from `npm run tokens`.

After a token change, a Claude Code session republishes the page with the new `paper.tokens.json`. The page is private, so its link is not kept in this repository; ask the owner for access.

### `index.css` structure (do not reorder)

Tailwind 4 is configured in CSS. The order of `frontend/src/index.css` is deliberate, and its comments explain each part:

1. `@layer theme, base, components, utilities;` and the two `@import ... layer(...)` lines for Tailwind's theme and preflight, spelled out instead of `@import "tailwindcss"`, so the component classes can live inside the utilities layer.
2. `@import './design/tokens.css'` (generated: `@theme` ramps, fonts, type sizes, `--pp-*` variables, the serif heading utilities and `@theme inline` colour roles).
3. `@source not '../scripts'`, `@plugin '@tailwindcss/typography'`, `@custom-variant dark (&:is(.dark *))` (the class-based dark mode) and `@custom-variant hover (&:hover)` (Tailwind 3 behaviour: hover styles apply on tap on touch devices; without it Tailwind 4 hides every `hover:` rule behind `@media (hover: hover)`).
4. `@theme { ... }`: animation names, Tailwind 3 line-heights, radii, shadows, gradients and keyframes.
5. Compatibility shims: default border colour, button cursor, placeholder colour, form field backgrounds, `space-y-*`.
6. `@layer utilities { ... }`: the legacy component classes (`.card`, `.btn-*`, `.badge-*`, `.input`, `.mode-*`, ...) and custom utilities, in the order that reproduces Tailwind 3's cascade. Do not use them in new code.
7. `@layer base { ... }`: mode variables, fonts, scrollbars, selection, headings.
8. The `prefers-reduced-motion` rule, unlayered on purpose so that it beats everything in the layers.

If a utility stops overriding a component class, or a dark rule stops applying, check whether something was moved across these sections before touching the CSS itself.

## Data model

Not applicable. Tokens are static files; theme and mode come from the saved `theme` value and `user.mode`.

## Configuration

| Setting | Where |
|---|---|
| Theme default | `prefers-color-scheme`, overridden by the saved `theme` in `localStorage` |
| Mode | `user.mode`, applied by `ModeContext` as `html[data-mode]`; it changes navigation and landing content, not colours |
| Fonts | Google Fonts `<link>` in `index.html` (Inter, Instrument Serif, JetBrains Mono) |
| Tailwind | `@tailwindcss/vite` in `vite.config.js`; all theme settings are in CSS (there is no `tailwind.config.js`) |

## Working on it

- **New UI:** use `components/ui/` and role utilities. Check it in the gallery in light and dark, and at 390 px width.
- **No `dark:` with semantic tokens.** `dark:` is only for the old ramps in unmigrated markup.
- **Old classes** (`.btn-primary`, `.card`, `.badge-*`, `.input`): fine to leave on pages you are not redesigning; replace them with components when you touch the page.
- **Visual changes:** run `npm run sweep` before and after and compare (see [Testing and CI](Testing-and-CI.md)). `npm run test:visual:update` after an intentional change to `/login` or `/register`.
- **New token:** add it to `tokens.json` and run `npm run tokens`; never put a hex value in JSX. (The cover's `--cover-*` colours in `index.css` are the one deliberate exception: the cover looks the same by day and by night.)
- **A Cahier page:** declare its route outside `ColumnPage` in `App.jsx`, build it from `Sheet` and its blocks, separate sections with `SheetGap`, and run the sweep to check it has no overflow at 320 px and reads well by day and by night.
- **Icons:** import from `components/icons`, never from a stock icon package; add a new one as described in [Icons](#icons).

## Known gaps

- Page code still has hard-coded sizes, palette classes, `dark:` pairs and emoji icons; aliases keep them on-palette. Lint rules for arbitrary sizes and palette classes (T-3, T-13) are not in place; they wait for the page redesign.
- Fonts are still loaded from Google Fonts, not self-hosted (T-14).
- Spinners freeze as a static arc under reduced motion.
- The app ships one JS chunk; Radix-based components add about 15 kB gzip on first use. Route code-splitting (#81) should come first, which is also why the shell's phone menu is hand-built.
- No page uses `Dialog`/`Drawer` yet. Six overlays are still hand-built: `OnboardingModal`, `AIResultModal`, `MyNotesEdit`, `Settings`, `AgentRun` and a local `Drawer` in `Assistant.jsx`.
- Not built yet: `Popover`/`Menu`, `Tooltip`, `ErrorState`, `Stepper`, toast actions (see the T-item table in the spec).
- Visual regression covers `/login` and `/register` (the cover); the gallery is not snapshotted.
- Cahier today: Progress, sign-in, registration, and all the learning pages (Topics and the grammar hub as shelves; a topic page, the grammar library, a lesson, a grammar topic, the dictionary and a news article as sheets; News as a front page; Discover as postcards). The other pages keep their layout, emoji and inline icons until their family's project (practice, conversation and notes, home, account).
- At 768 px with the sidebar open, the label's detail lines on Progress can end in an ellipsis (the values stay whole).
- At 320 px the activity names in the recent-XP list on Progress are cut short with an ellipsis.
- Notes in red pen no longer truncate themselves: a note much longer than about 12 characters would overflow the sheet at 320 px. Today's notes are all short; keep new ones short too.
- `IconButton` always passes `mono` to an icon component, and a caller can override an icon's `aria-hidden` and `role` through extra props.
- The detailed list of small Cahier gaps is in the spec, section 8.
