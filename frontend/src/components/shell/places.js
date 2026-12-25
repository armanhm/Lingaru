import {
  AgentsIcon, AssistantIcon, ConjugationIcon, DictationIcon, DiscoverIcon, ErrorIcon, ExamIcon,
  FlashcardsIcon, GamesIcon, GrammarIcon, LogOutIcon, NewsIcon, NotesIcon, OurNotesIcon,
  PracticeIcon, ProgressIcon, PronunciationIcon, ReportIcon, SettingsIcon, SuccessIcon, TodayIcon, TopicsIcon,
  YouIcon,
} from "../icons";
import { isTcfLearner } from "../../lib/tcf";

/*
 * The five places of the glass menu and what each hub holds. Deeper pages
 * keep their URLs: `placeFor` says which place a URL belongs to, so the menu
 * can mark it. Where a page sits (sky or sheet) is declared at its route
 * (Surface.jsx), not here.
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
  you: { exact: ["/you", "/report"], prefixes: ["/progress", "/my-notes", "/settings"] },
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

/*
 * What each hub lists: a link (`to`) or an action (`action`), a label, one
 * line and a drawn icon; a page also has a hint, the few words of its row in
 * the panel beside the left menu (SidePanel.jsx). `languages` limits an item
 * to learners of those languages; `tcf` to learners of French with a TCF
 * target; `examLead` items lead the hub in exam mode and close it in the other
 * modes.
 */
export const HUB_ITEMS = {
  practice: [
    { to: "/exam-prep", labelKey: "nav.examPrep", lineKey: "shell.lines.examPrep", hintKey: "shell.hints.examPrep", icon: ExamIcon, examLead: true },
    { to: "/practice/dictation", labelKey: "nav.dictation", lineKey: "shell.lines.dictation", hintKey: "shell.hints.dictation", icon: DictationIcon },
    { to: "/practice/pronunciation", labelKey: "nav.pronunciation", lineKey: "shell.lines.pronunciation", hintKey: "shell.hints.pronunciation", icon: PronunciationIcon },
    { to: "/practice/conjugation", labelKey: "nav.conjugation", lineKey: "shell.lines.conjugation", hintKey: "shell.hints.conjugation", icon: ConjugationIcon },
    { to: "/practice/srs", labelKey: "nav.flashcards", lineKey: "shell.lines.flashcards", hintKey: "shell.hints.flashcards", icon: FlashcardsIcon },
    { action: "review", labelKey: "shell.review.due", lineKey: "shell.review.line", icon: SuccessIcon, languages: ["fr"] },
    { to: "/mini-games", labelKey: "nav.miniGames", lineKey: "shell.lines.miniGames", hintKey: "shell.hints.miniGames", icon: GamesIcon },
    { to: "/grammar", labelKey: "nav.grammarBooster", lineKey: "shell.lines.grammar", hintKey: "shell.hints.grammar", icon: GrammarIcon },
  ],
  read: [
    { to: "/news", labelKey: "nav.news", lineKey: "shell.lines.news", hintKey: "shell.hints.news", icon: NewsIcon },
    { to: "/discover", labelKey: "nav.discover", lineKey: "shell.lines.discover", hintKey: "shell.hints.discover", icon: DiscoverIcon },
    { to: "/topics", labelKey: "nav.topics", lineKey: "shell.lines.topics", hintKey: "shell.hints.topics", icon: TopicsIcon },
    { to: "/our-notes", labelKey: "nav.ourNotes", lineKey: "shell.lines.ourNotes", hintKey: "shell.hints.ourNotes", icon: OurNotesIcon, languages: ["en"] },
  ],
  ask: [
    { to: "/assistant", labelKey: "nav.assistant", lineKey: "shell.lines.assistant", hintKey: "shell.hints.assistant", icon: AssistantIcon },
    { to: "/agents", labelKey: "nav.agents", lineKey: "shell.lines.agents", hintKey: "shell.hints.agents", icon: AgentsIcon },
  ],
  you: [
    { to: "/progress", labelKey: "nav.progress", lineKey: "shell.lines.progress", hintKey: "shell.hints.progress", icon: ProgressIcon },
    { to: "/report", labelKey: "nav.report", lineKey: "shell.lines.report", hintKey: "shell.hints.report", icon: ReportIcon, languages: ["fr"], tcf: true },
    { to: "/progress/mistakes", labelKey: "nav.mistakes", lineKey: "shell.lines.mistakes", hintKey: "shell.hints.mistakes", icon: ErrorIcon },
    { to: "/my-notes", labelKey: "nav.myNotes", lineKey: "shell.lines.myNotes", hintKey: "shell.hints.myNotes", icon: NotesIcon },
    { to: "/settings", labelKey: "nav.settings", lineKey: "shell.lines.settings", hintKey: "shell.hints.settings", icon: SettingsIcon },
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

/** A hub's items for the signed-in user, as its page shows them. */
export function hubItemsForUser(place, user) {
  return hubItemsFor(place, {
    mode: user?.mode || "general",
    language: user?.target_language || "fr",
    tcf: isTcfLearner(user),
  });
}

/** The pages among them, without the actions: what the panel beside the left menu lists. */
export function hubPagesForUser(place, user) {
  return hubItemsForUser(place, user).filter((item) => item.to);
}

/** The item a URL is on, itself or a page under it (the closest one wins), or null. */
export function pageFor(pathname, items) {
  const path = normalisePath(pathname);
  return items
    .filter(({ to }) => path === to || path.startsWith(`${to}/`))
    .reduce((best, item) => (best && best.to.length >= item.to.length ? best : item), null);
}
