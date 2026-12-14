import {
  AgentsIcon, AssistantIcon, ConjugationIcon, DictationIcon, DiscoverIcon, ErrorIcon, ExamIcon,
  FlashcardsIcon, GamesIcon, GrammarIcon, LogOutIcon, NewsIcon, NotesIcon, OurNotesIcon,
  PracticeIcon, ProgressIcon, PronunciationIcon, ReportIcon, SettingsIcon, TodayIcon, TopicsIcon,
  YouIcon,
} from "../icons";

/*
 * The five places of the glass menu, what each hub holds, and which pages are
 * already redesigned (they sit on the sky; every other page sits on the glass
 * sheet). Deeper pages keep their URLs: `placeFor` says which place a URL
 * belongs to, so the menu can mark it.
 */

export const PLACES = [
  { key: "today", to: "/today" },
  { key: "practice", to: "/practice" },
  { key: "read", to: "/read" },
  { key: "ask", to: "/ask" },
  { key: "you", to: "/you" },
];

// The drawn icon of each place in the menu.
export const PLACE_ICONS = {
  today: TodayIcon,
  practice: PracticeIcon,
  read: TopicsIcon,
  ask: AssistantIcon,
  you: YouIcon,
};

// The pages that are redesigned and sit directly on the sky (exact paths).
export const REDESIGNED = ["/today", "/practice", "/read", "/ask", "/you"];

/** A URL path as the router matches it: without case, a trailing slash ignored. */
export function normalisePath(pathname) {
  const lower = String(pathname || "/").toLowerCase();
  return lower.length > 1 ? lower.replace(/\/+$/, "") || "/" : lower;
}

// Each place's URLs: `exact` paths, and `prefixes` that also cover their
// child paths (`/news` covers `/news/3`, never `/newsletter`).
const PLACE_PATHS = {
  today: { exact: ["/", "/dashboard"], prefixes: ["/today"] },
  practice: { exact: [], prefixes: ["/practice", "/mini-games", "/grammar", "/exam-prep"] },
  read: { exact: ["/read", "/discover", "/documents"], prefixes: ["/news", "/topics", "/lesson", "/our-notes"] },
  ask: { exact: ["/ask"], prefixes: ["/assistant", "/agents"] },
  you: { exact: ["/you", "/report", "/settings"], prefixes: ["/progress", "/my-notes"] },
};

/** The place a URL belongs to (`today`, `practice`, `read`, `ask`, `you`), or null (the dictionary). */
export function placeFor(pathname) {
  const path = normalisePath(pathname);
  for (const [key, { exact, prefixes }] of Object.entries(PLACE_PATHS)) {
    if (exact.includes(path)) return key;
    if (prefixes.some((p) => path === p || path.startsWith(`${p}/`))) return key;
  }
  return null;
}

/** Whether the page at this URL sits on the glass sheet. The index `/` only
 *  redirects to the learner's landing page, so it draws no sheet of its own. */
export function onGlassSheet(pathname) {
  const path = normalisePath(pathname);
  return path !== "/" && !REDESIGNED.includes(path);
}

/*
 * What each hub lists: a link (`to`) or an action (`action`), a label, one
 * line and a drawn icon. `languages` limits an item to learners of those
 * languages; `tcf` to learners of French with a TCF target; `examLead` items
 * lead the hub in exam mode and close it in the other modes.
 */
export const HUB_ITEMS = {
  practice: [
    { to: "/exam-prep", labelKey: "nav.examPrep", lineKey: "shell.lines.examPrep", icon: ExamIcon, examLead: true },
    { to: "/practice/dictation", labelKey: "nav.dictation", lineKey: "shell.lines.dictation", icon: DictationIcon },
    { to: "/practice/pronunciation", labelKey: "nav.pronunciation", lineKey: "shell.lines.pronunciation", icon: PronunciationIcon },
    { to: "/practice/conjugation", labelKey: "nav.conjugation", lineKey: "shell.lines.conjugation", icon: ConjugationIcon },
    { to: "/practice/srs", labelKey: "nav.flashcards", lineKey: "shell.lines.flashcards", icon: FlashcardsIcon },
    { to: "/mini-games", labelKey: "nav.miniGames", lineKey: "shell.lines.miniGames", icon: GamesIcon },
    { to: "/grammar", labelKey: "nav.grammarBooster", lineKey: "shell.lines.grammar", icon: GrammarIcon },
  ],
  read: [
    { to: "/news", labelKey: "nav.news", lineKey: "shell.lines.news", icon: NewsIcon },
    { to: "/discover", labelKey: "nav.discover", lineKey: "shell.lines.discover", icon: DiscoverIcon },
    { to: "/topics", labelKey: "nav.topics", lineKey: "shell.lines.topics", icon: TopicsIcon },
    { to: "/our-notes", labelKey: "nav.ourNotes", lineKey: "shell.lines.ourNotes", icon: OurNotesIcon, languages: ["en"] },
  ],
  ask: [
    { to: "/assistant", labelKey: "nav.assistant", lineKey: "shell.lines.assistant", icon: AssistantIcon },
    { to: "/agents", labelKey: "nav.agents", lineKey: "shell.lines.agents", icon: AgentsIcon },
  ],
  you: [
    { to: "/progress", labelKey: "nav.progress", lineKey: "shell.lines.progress", icon: ProgressIcon },
    { to: "/report", labelKey: "nav.report", lineKey: "shell.lines.report", icon: ReportIcon, languages: ["fr"], tcf: true },
    { to: "/progress/mistakes", labelKey: "nav.mistakes", lineKey: "shell.lines.mistakes", icon: ErrorIcon },
    { to: "/my-notes", labelKey: "nav.myNotes", lineKey: "shell.lines.myNotes", icon: NotesIcon },
    { to: "/settings", labelKey: "nav.settings", lineKey: "shell.lines.settings", icon: SettingsIcon },
    { action: "logout", labelKey: "nav.logout", lineKey: "shell.lines.logout", icon: LogOutIcon },
  ],
};

/** A hub's items for this learner: `mode` orders them, `language` and `tcf` filter them. */
export function hubItemsFor(place, { mode, language, tcf }) {
  const items = (HUB_ITEMS[place] || []).filter(
    (it) => (!it.languages || it.languages.includes(language)) && (!it.tcf || tcf),
  );
  const lead = items.filter((it) => it.examLead);
  const rest = items.filter((it) => !it.examLead);
  return mode === "exam" ? [...lead, ...rest] : [...rest, ...lead];
}
