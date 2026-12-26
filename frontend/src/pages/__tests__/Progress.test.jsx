import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({
  getStats: vi.fn(),
  getBadges: vi.fn(),
  getLeaderboard: vi.fn(),
  getXPHistory: vi.fn(),
  getTrendReport: vi.fn(),
  getOpenMistakeCount: vi.fn(),
  getKnownWords: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { username: "camille" } }));

vi.mock("../../api/gamification", () => ({
  getStats: api.getStats,
  getBadges: api.getBadges,
  getLeaderboard: api.getLeaderboard,
  getXPHistory: api.getXPHistory,
  getTrendReport: api.getTrendReport,
}));
vi.mock("../../api/progress", () => ({
  getOpenMistakeCount: api.getOpenMistakeCount,
  getKnownWords: api.getKnownWords,
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import Progress from "../Progress";

const ok = (data) => Promise.resolve({ data });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const STATS = {
  total_xp: 120,
  level: 1,
  level_name: "Explorateur",
  current_streak: 4,
  longest_streak: 9,
  rank: 2,
  next_level: 2,
  xp_to_next_level: 380,
};

const badge = (criteria_type, criteria_value, extra = {}) => ({
  id: `${criteria_type}-${criteria_value}`,
  name: `API name ${criteria_type} ${criteria_value}`,
  description: "d",
  icon: "trophy",
  criteria_type,
  criteria_value,
  ...extra,
});

const ALL = [
  ["quizzes_completed", 1],
  ["quizzes_completed", 50],
  ["perfect_quizzes", 1],
  ["streak_days", 7],
  ["streak_days", 30],
  ["total_xp", 1000],
  ["total_xp", 10000],
  ["ai_conversations", 10],
  ["level", 500],
  ["level", 10000],
];

const TWO_EARNED = {
  earned: [
    badge("perfect_quizzes", 1, { earned_at: "2026-11-21T09:00:00Z" }),
    badge("quizzes_completed", 1, { earned_at: "2026-11-12T09:00:00Z" }),
  ],
  available: [
    badge("quizzes_completed", 50, { current_value: 12 }),
    badge("streak_days", 7, { current_value: 4 }),
    badge("streak_days", 30, { current_value: 4 }),
    badge("total_xp", 1000, { current_value: 120 }),
    badge("total_xp", 10000, { current_value: 120 }),
    badge("ai_conversations", 10, { current_value: 3 }),
    badge("level", 500, { current_value: 100 }),
    badge("level", 10000, { current_value: 120 }),
  ],
};

// GET /progress/srs/words/, as apps/progress/known_words.py answers it.
const wordsOf = ([fresh, settling, known, lasting], hardest = []) => ({
  total: fresh + settling + known + lasting,
  mastered: known + lasting,
  groups: [
    { key: "fresh", count: fresh },
    { key: "settling", count: settling },
    { key: "known", count: known },
    { key: "lasting", count: lasting },
  ],
  hardest,
});
const NO_WORDS = wordsOf([0, 0, 0, 0]);
const MANY_WORDS = wordsOf(
  [61, 1093, 58, 28],
  [
    { id: 1, word: "le théâtre", translation: "theatre" },
    { id: 2, word: "pourtant", translation: "however" },
    { id: 3, word: "OK", translation: "" },
  ],
);

const leaders = (n, self = {}) =>
  Array.from({ length: n }, (_, i) => ({
    username: self[i + 1] ?? `learner${i + 1}`,
    total_xp: 5000 - i * 10,
    level: 3,
    current_streak: 1,
  }));

function setup({
  stats = STATS,
  badges = TWO_EARNED,
  board = leaders(3, { 2: "camille" }),
  history = [],
  trend = ok({ week: { total_xp: 35 } }),
  mistakes = Promise.resolve(0),
  words = ok(NO_WORDS),
} = {}) {
  api.getStats.mockImplementation(() => ok(stats));
  api.getBadges.mockImplementation(() => ok(badges));
  api.getLeaderboard.mockImplementation(() => ok({ count: board.length, results: board }));
  api.getXPHistory.mockImplementation(() =>
    history instanceof Promise ? history : ok({ results: history }),
  );
  api.getTrendReport.mockImplementation(() => trend);
  api.getOpenMistakeCount.mockImplementation(() => mistakes);
  api.getKnownWords.mockImplementation(() => words);
}

function renderPage(address = "/progress") {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Progress />
    </MemoryRouter>,
  );
}

const label = () => screen.findByTestId("progress-label");
const marks = () => screen.getByRole("list", { name: /badges/i });

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { username: "camille" };
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Progress: the label", () => {
  it("shows level, experience and days in a row with their details", async () => {
    setup();
    renderPage();
    const box = within(await label());
    expect(box.getByText("Level")).toBeInTheDocument();
    expect(box.getByText("Explorateur")).toBeInTheDocument();
    expect(box.getByText("380 XP to Apprenti")).toBeInTheDocument();
    expect(box.getByText("Experience")).toBeInTheDocument();
    expect(box.getByText("120 XP")).toBeInTheDocument();
    expect(await box.findByText("35 this week")).toBeInTheDocument();
    expect(box.getByText("Days in a row")).toBeInTheDocument();
    expect(box.getByText("4")).toBeInTheDocument();
    expect(box.getByText("Your longest: 9")).toBeInTheDocument();
  });

  it("names the level from the locale by index, not from the API's text", async () => {
    setup({ stats: { ...STATS, level_name: "Explorer (stale)", level: 0 } });
    renderPage();
    const box = within(await label());
    // next_level 2 means the current level is 1, whatever the stored `level` says.
    expect(box.getByText("Explorateur")).toBeInTheDocument();
    expect(screen.queryByText(/stale/)).toBeNull();
  });

  it("uses French captions when the interface is French", async () => {
    await i18n.changeLanguage("fr");
    setup();
    renderPage();
    const box = within(await label());
    expect(box.getByText("Niveau")).toBeInTheDocument();
    expect(box.getByText("Expérience")).toBeInTheDocument();
    expect(box.getByText("Jours de suite")).toBeInTheDocument();
  });

  it("shows only the longest run when the current one is 0", async () => {
    setup({ stats: { ...STATS, current_streak: 0 } });
    renderPage();
    const box = within(await label());
    expect(box.getByText("Longest run")).toBeInTheDocument();
    expect(box.getByText("9 days")).toBeInTheDocument();
    expect(box.queryByText("Days in a row")).toBeNull();
    expect(box.queryByText("0")).toBeNull();
  });

  it("new learner: zeros, and the next level is one hundred away", async () => {
    setup({
      stats: { ...STATS, total_xp: 0, level: 0, current_streak: 0, longest_streak: 0, next_level: 1, xp_to_next_level: 100 },
      badges: { earned: [], available: ALL.map(([t, v]) => badge(t, v, { current_value: 0 })) },
      trend: ok({ week: { total_xp: 0 } }),
    });
    renderPage();
    const box = within(await label());
    expect(box.getByText("Débutant")).toBeInTheDocument();
    expect(box.getByText("100 XP to Explorateur")).toBeInTheDocument();
    expect(box.getByText("0 XP")).toBeInTheDocument();
    // No run yet: no card for it.
    expect(box.queryByText("0")).toBeNull();
    expect(box.getAllByRole("term")).toHaveLength(2);
    expect(screen.getByText("0 of 10")).toBeInTheDocument();
    const list = marks();
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list.querySelectorAll("svg circle")).toHaveLength(3);
  });

  it("no level when next_level is missing from the response (only an explicit null is the top)", async () => {
    const { next_level: _n, xp_to_next_level: _x, ...rest } = STATS;
    setup({ stats: rest });
    renderPage();
    const box = within(await label());
    expect(box.queryByText("Level")).toBeNull();
    expect(box.queryByText("Expert")).toBeNull();
    expect(box.queryByText("Explorateur")).toBeNull();
    expect(box.getByText("Experience")).toBeInTheDocument();
  });

  it("no detail when xp_to_next_level is missing although next_level is set", async () => {
    setup({ stats: { ...STATS, xp_to_next_level: null } });
    renderPage();
    const box = within(await label());
    expect(box.getByText("Explorateur")).toBeInTheDocument();
    expect(box.queryByText(/XP to/)).toBeNull();
  });

  it("top level: no detail line under the level", async () => {
    setup({ stats: { ...STATS, total_xp: 12000, next_level: null, xp_to_next_level: null } });
    renderPage();
    const box = within(await label());
    expect(box.getByText("Expert")).toBeInTheDocument();
    expect(box.queryByText(/XP to/)).toBeNull();
  });
});

describe("Progress: the overview moved from the dashboard", () => {
  it("shows the stats above the label and no skills dial", async () => {
    setup();
    renderPage();
    const stats = await screen.findByTestId("progress-stats");
    expect(within(stats).getByText("4")).toBeInTheDocument();
    expect(within(stats).getByText("120")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Skills" })).toBeNull();
    expect(screen.queryByText("Vocabulary")).toBeNull();
    expect(stats.compareDocumentPosition(screen.getByTestId("progress-label")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the overview leaves a streak of 0 out", async () => {
    setup({ stats: { ...STATS, current_streak: 0 } });
    renderPage();
    const stats = await screen.findByTestId("progress-stats");
    expect(within(stats).getByText("120")).toBeInTheDocument();
    expect(within(stats).queryByText("day streak")).toBeNull();
    expect(within(stats).queryByText("0")).toBeNull();
  });

  // GET /gamification/trend/, the keys pinned by backend/apps/gamification/tests/test_trend_report.py.
  const activity = (activity_type, total, count) => ({ activity_type, total, count });
  const mistake = (user_answer, correct_answer) => ({ user_answer, correct_answer, mistake_type: "other" });

  it("recent activity comes from the week's trend", async () => {
    setup({
      trend: ok({
        week: { total_xp: 1235 },
        streak: 4,
        top_activities: [activity("srs_review", 1163, 6), activity("quiz_correct", 72, 1)],
        sample_mistakes: [mistake("au le marché", "au marché")],
      }),
    });
    renderPage();
    const box = within(await screen.findByTestId("progress-recent"));
    const rows = box.getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("6 this week");
    expect(rows[0]).toHaveTextContent("+1,163 XP");
    expect(rows[1]).toHaveTextContent("+72 XP");
    expect(rows[2]).toHaveTextContent('Mistake: "au le marché"');
    // The report has no dates for them.
    expect(rows[2]).toHaveTextContent("recently");
    expect(rows[2]).toHaveTextContent("→ au marché");
    expect(rows[3]).toHaveTextContent("4-day streak");
  });

  it("a mistake without an answer, or without a correction, still says what it is", async () => {
    setup({
      trend: ok({
        week: { total_xp: 0 },
        streak: 0,
        top_activities: [],
        sample_mistakes: [mistake("", "au marché"), mistake("au le marché", "")],
      }),
    });
    renderPage();
    const rows = within(await screen.findByTestId("progress-recent")).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Recent mistake");
    expect(rows[0]).toHaveTextContent("→ au marché");
    expect(rows[1]).toHaveTextContent("to review");
  });

  it("cuts no name to a few letters: a line without room for the XP puts it below", async () => {
    setup({ trend: ok({ week: { total_xp: 0 }, streak: 0, top_activities: [activity("srs_review", 72, 6)], sample_mistakes: [] }) });
    renderPage();
    const row = await screen.findByText("Flashcard reviewed");
    expect(row).not.toHaveClass("truncate");
    expect(row.closest("li")).toHaveClass("flex-wrap");
  });

  it("the overview keeps one column: no empty second column beside the week", async () => {
    setup({ trend: ok({ week: { total_xp: 0 } }) });
    renderPage();
    const box = await screen.findByTestId("progress-recent");
    for (let el = box.parentElement; el && el !== document.body; el = el.parentElement) {
      expect(el.className, el.outerHTML.slice(0, 60)).not.toMatch(/grid-cols-2/);
    }
  });

  it("recent activity says so when there is none", async () => {
    setup({ trend: ok({ week: { total_xp: 0 } }) });
    renderPage();
    const box = await screen.findByTestId("progress-recent");
    expect(within(box).getByText("No recent activity")).toBeInTheDocument();
  });

  it("the exam countdown shows only with an exam date", async () => {
    setup();
    const { unmount } = renderPage();
    await screen.findByTestId("progress-stats");
    expect(screen.queryByTestId("progress-exam")).toBeNull();
    unmount();

    const d = new Date();
    d.setDate(d.getDate() + 47);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    auth.user = { username: "camille", tcf_exam_date: iso };
    setup();
    renderPage();
    const exam = await screen.findByTestId("progress-exam");
    expect(within(exam).getByText("47")).toBeInTheDocument();
  });
});

const WORDS_TITLE = "How well you know your words";
const wordsPanel = async (name = WORDS_TITLE) => within(await screen.findByRole("region", { name }));
const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("Progress: how well you know your words", () => {
  it("stands between the number cards and the marks", async () => {
    setup({ words: ok(MANY_WORDS) });
    renderPage();
    const heading = await screen.findByRole("heading", { level: 2, name: WORDS_TITLE });
    expect(follows(await label(), heading)).toBe(true);
    expect(follows(heading, marks())).toBe(true);
  });

  it("says how many words, how many will stay, and lists the groups with their numbers", async () => {
    setup({ words: ok(MANY_WORDS) });
    renderPage();
    const panel = await wordsPanel();
    expect(panel.getByText("1,240 words so far")).toBeInTheDocument();
    expect(panel.getByText("86 words").parentElement).toHaveTextContent(
      "You are likely to remember 86 words for 3 weeks or more.",
    );
    const rows = within(panel.getByRole("list", { name: WORDS_TITLE })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("[data-group]").textContent)).toEqual([
      "Still fresh less than a week",
      "Settling in 1 to 3 weeks",
      "Well known 3 weeks to 3 months",
      "Here to stay more than 3 months",
    ]);
    // Seen as a number at the end of the bar, heard as "61 words".
    expect(within(rows[0]).getByText("61")).toHaveAttribute("aria-hidden", "true");
    expect(within(rows[0]).getByText("61 words")).toHaveClass("sr-only");
    expect(within(rows[1]).getByText("1,093")).toBeInTheDocument();
  });

  it("draws the bars to one scale: the largest group is full, zero is only a mark", async () => {
    setup({ words: ok(wordsOf([20, 10, 0, 1])) });
    renderPage();
    const panel = await wordsPanel();
    const bars = panel.getAllByTestId("words-bar");
    expect(bars.map((bar) => bar.style.getPropertyValue("--share"))).toEqual(["1", "0.5", "", "0.05"]);
    expect(bars[2]).toHaveClass("w-0.5");
    for (const bar of bars) expect(bar).toHaveAttribute("aria-hidden", "true");
  });

  it("the first days: no promise of 0 words, but how words move down", async () => {
    setup({ words: ok(wordsOf([5, 0, 0, 0])) });
    renderPage();
    const panel = await wordsPanel();
    expect(panel.getByText("5 words so far")).toBeInTheDocument();
    expect(
      panel.getByText("Your first words are in. The longer you keep knowing them, the further down they move."),
    ).toBeInTheDocument();
    expect(panel.queryByText(/likely to remember/)).toBeNull();
    expect(panel.queryByText("Hardest for you right now")).toBeNull();
    expect(panel.getAllByRole("list")).toHaveLength(1);
  });

  it("one word is singular", async () => {
    setup({ words: ok(wordsOf([0, 0, 1, 0])) });
    renderPage();
    const panel = await wordsPanel();
    expect(panel.getByText("1 word so far")).toBeInTheDocument();
    expect(panel.getByText("1 word", { selector: "strong" })).toBeInTheDocument();
  });

  it("the hardest words carry their language, and a missing translation leaves nothing", async () => {
    setup({ words: ok(MANY_WORDS) });
    renderPage();
    const panel = await wordsPanel();
    const list = within(panel.getByRole("list", { name: "Hardest for you right now" }));
    expect(list.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "le théâtre theatre",
      "pourtant however",
      "OK",
    ]);
    expect(list.getByText("le théâtre")).toHaveAttribute("lang", "fr");
    expect(list.getByText("theatre")).toHaveAttribute("lang", "en");
  });

  it("a learner of English reads the English word first", async () => {
    auth.user = { username: "lea", target_language: "en" };
    setup({ words: ok(wordsOf([3, 0, 0, 0], [{ id: 1, word: "however", translation: "pourtant" }])) });
    renderPage();
    const panel = await wordsPanel();
    expect(panel.getByText("however")).toHaveAttribute("lang", "en");
    expect(panel.getByText("pourtant")).toHaveAttribute("lang", "fr");
  });

  it("speaks French, with tu", async () => {
    await i18n.changeLanguage("fr");
    setup({ words: ok(MANY_WORDS) });
    renderPage();
    const panel = await wordsPanel("À quel point connais-tu tes mots\u202f?");
    expect(panel.getByText("86 mots").parentElement).toHaveTextContent(
      "Tu te souviendras sans doute de 86 mots pendant au moins 3 semaines.",
    );
    for (const name of ["Encore fragiles", "Ils s'installent", "Bien connus", "Acquis"]) {
      expect(panel.getByText(name)).toBeInTheDocument();
    }
    expect(panel.getByRole("list", { name: "Les plus difficiles pour toi en ce moment" })).toBeInTheDocument();
  });

  it("no word started yet: no panel, and the rest of the page is there", async () => {
    setup();
    renderPage();
    await label();
    expect(marks()).toBeInTheDocument();
    expect(screen.queryByText(WORDS_TITLE)).toBeNull();
  });

  it("the numbers cannot be loaded: no panel, no message, and the rest of the page is there", async () => {
    setup({ words: Promise.reject(new Error("down")), mistakes: Promise.resolve(2) });
    renderPage();
    await screen.findByText("à revoir");
    expect(marks()).toBeInTheDocument();
    expect(screen.queryByText(WORDS_TITLE)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a slow answer moves nothing: what stands below waits for it", async () => {
    const words = deferred();
    setup({ words: words.promise, mistakes: Promise.resolve(2), history: [] });
    renderPage();
    // What stands above is there at once.
    await label();
    expect(screen.getByTestId("progress-stats")).toBeInTheDocument();
    for (const name of ["Badges", "Ranking", "Recent XP"]) {
      expect(screen.queryByRole("heading", { name })).toBeNull();
    }
    expect(screen.queryByText("à revoir")).toBeNull();
    // The page does not look finished: a quiet line stands last, where the panel will.
    const waiting = screen.getByRole("status");
    expect(waiting).toHaveTextContent("Loading");
    expect(follows(await label(), waiting)).toBe(true);
    expect(waiting.parentElement.lastElementChild).toBe(waiting);

    await act(async () => words.resolve({ data: MANY_WORDS }));
    expect(screen.queryByRole("status")).toBeNull();
    const order = [WORDS_TITLE, "Badges", "Ranking", "Recent XP"].map((name) => screen.getByRole("heading", { name }));
    for (let i = 1; i < order.length; i += 1) expect(follows(order[i - 1], order[i])).toBe(true);
    expect(screen.getByText("à revoir")).toBeInTheDocument();
  });

  it("a slow trend report moves nothing either: Recent activity grows before the panel is there", async () => {
    const trend = deferred();
    setup({ words: ok(MANY_WORDS), trend: trend.promise });
    renderPage();
    await label();
    expect(screen.queryByRole("heading", { name: WORDS_TITLE })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
    expect(screen.getByRole("status")).toBeInTheDocument();
    // Not read yet is not "none".
    const box = within(screen.getByTestId("progress-recent"));
    expect(box.getByText("Loading…")).toBeInTheDocument();
    expect(box.queryByText("No recent activity")).toBeNull();

    await act(async () => trend.resolve({ data: { week: { total_xp: 35 }, streak: 4 } }));
    expect(screen.getByText("4-day streak")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: WORDS_TITLE })).toBeInTheDocument();
    expect(marks()).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("after Retry the page waits for the new numbers, not for the ones that failed", async () => {
    setup({ words: Promise.reject(new Error("down")) });
    api.getStats.mockImplementationOnce(() => Promise.reject(new Error("down")));
    renderPage();
    await screen.findByRole("alert");
    const words = deferred();
    api.getKnownWords.mockImplementation(() => words.promise);
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    await label();
    expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
    await act(async () => words.resolve({ data: MANY_WORDS }));
    expect(screen.getByRole("heading", { name: WORDS_TITLE })).toBeInTheDocument();
    expect(marks()).toBeInTheDocument();
  });
});

describe("Progress: the marks", () => {
  it("shows the earned marks, then three pencil marks closest to completion first", async () => {
    setup();
    renderPage();
    await label();
    const list = marks();
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(within(items[0]).getByText("20/20")).toBeInTheDocument();
    expect(within(items[1]).getByText("Vu")).toBeInTheDocument();
    expect(items[0]).toHaveTextContent(/Perfect score.*Earned/);
    expect(items[2]).toHaveTextContent("4 of 7 days");
    expect(items[3]).toHaveTextContent("3 of 10 conversations");
    expect(items[4]).toHaveTextContent("12 of 50 quizzes");
    expect(screen.getByText("2 of 10")).toBeInTheDocument();
    expect(screen.getByText("2 of 10 earned")).toHaveClass("sr-only");
  });

  it("brings the marks into view when the address asks for them (the message of a new badge)", async () => {
    const seen = [];
    Element.prototype.scrollIntoView = function scrollIntoView() {
      seen.push(this.textContent);
    };
    try {
      setup();
      const page = renderPage("/progress");
      await screen.findByRole("list", { name: /badges/i });
      expect(seen).toEqual([]);
      page.unmount();
      renderPage("/progress#progress-marks");
      await screen.findByRole("list", { name: /badges/i });
      expect(seen).toEqual(["Badges"]);
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it("reveals the rest in place with 'See all ten'", async () => {
    setup();
    renderPage();
    await label();
    expect(screen.getByText(/Five more to earn/)).toBeInTheDocument();
    const user = userEvent.setup();
    const more = screen.getByRole("button", { name: "See all ten" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(within(marks()).getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
  });

  it("on phones an earned mark still says 'Earned' to assistive technology", async () => {
    setup();
    renderPage();
    await label();
    const first = within(marks()).getAllByRole("listitem")[0];
    const phone = [...first.querySelectorAll(".md\\:hidden")].find((el) => el.textContent.includes("Nov"));
    expect(phone).toBeTruthy();
    expect(within(phone).getByText(/^Earned Nov 21$/)).toHaveClass("sr-only");
    expect(within(phone).getByText("Nov 21")).toHaveAttribute("aria-hidden", "true");
  });

  it("dates an earned mark in the interface language", async () => {
    await i18n.changeLanguage("fr");
    setup();
    renderPage();
    await label();
    const list = screen.getByRole("list", { name: "Badges" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("Obtenu le 21 nov.");
  });

  it("French: 'one more to earn' is singular", async () => {
    await i18n.changeLanguage("fr");
    setup({
      badges: {
        earned: TWO_EARNED.earned,
        available: TWO_EARNED.available.slice(0, 4),
      },
    });
    renderPage();
    await label();
    expect(screen.getByText(/Encore un à obtenir\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voir les six" })).toBeInTheDocument();
  });

  it("all ten earned: no pencil marks and no 'See all'", async () => {
    setup({
      badges: {
        earned: ALL.map(([t, v], i) => badge(t, v, { earned_at: `2026-11-${String(10 + i).padStart(2, "0")}T09:00:00Z` })),
        available: [],
      },
    });
    renderPage();
    await label();
    const list = marks();
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(list.querySelectorAll("svg circle")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /See all/ })).toBeNull();
    expect(screen.getByText("10 of 10")).toBeInTheDocument();
  });
});

describe("Progress: the ranking", () => {
  it("says 'all time' beside the heading", async () => {
    setup();
    renderPage();
    await label();
    expect(screen.getByText("all time")).toBeInTheDocument();
  });

  it("shows five rows and adds the learner's own row when ranked 37", async () => {
    setup({ stats: { ...STATS, rank: 37 }, board: leaders(50, { 37: "camille" }) });
    renderPage();
    await label();
    const list = screen.getByRole("list", { name: /ranking/i });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(6);
    expect(within(rows[5]).getByText("37")).toBeInTheDocument();
    expect(rows[5]).toHaveTextContent("camille (you)");
  });

  it("numbers tied learners with the same rank, the learner's own row by the same rule", async () => {
    const xp = [500, 400, 400, 300, 300, 300, 100];
    const board = xp.map((total_xp, i) => ({
      username: i === 5 ? "camille" : `learner${i + 1}`,
      total_xp,
      level: 2,
      current_streak: 1,
    }));
    setup({ stats: { ...STATS, total_xp: 300, rank: 4 }, board });
    renderPage();
    await label();
    const rows = within(screen.getByRole("list", { name: /ranking/i })).getAllByRole("listitem");
    const notes = rows.map((r) => r.querySelector("[aria-hidden='true']").textContent);
    expect(notes).toEqual(["1", "2", "2", "4", "4", "4"]);
    expect(rows[5]).toHaveTextContent("camille (you)");
    expect(within(rows[5]).getByText("Rank 4")).toHaveClass("sr-only");
  });

  it("does not repeat the learner when they are in the top five", async () => {
    setup();
    renderPage();
    await label();
    const rows = within(screen.getByRole("list", { name: /ranking/i })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("camille (you)");
  });
});

describe("Progress: the mistake journal line", () => {
  it("12 open mistakes: 'à revoir' as a note before a link to the journal", async () => {
    setup({ mistakes: Promise.resolve(12) });
    renderPage();
    const link = await screen.findByRole("link", { name: /Twelve mistakes are waiting in your mistake journal/ });
    expect(link).toHaveAttribute("href", "/progress/mistakes");
    const note = screen.getByText("à revoir");
    expect(note).toHaveAttribute("lang", "fr");
    expect(note.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no open mistakes: no line", async () => {
    setup({ mistakes: Promise.resolve(0) });
    renderPage();
    await label();
    expect(screen.queryByText("à revoir")).toBeNull();
  });

  it("stays French when the interface is English", async () => {
    setup({ mistakes: Promise.resolve(1) });
    renderPage();
    expect(await screen.findByText("à revoir")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /One mistake is waiting/ })).toBeInTheDocument();
  });
});

describe("Progress: the mistake line does not move", () => {
  it("waits for the history when the count arrives first, then sits below it", async () => {
    const history = deferred();
    const count = deferred();
    setup({ history: history.promise, mistakes: count.promise });
    renderPage();
    await label();
    await act(async () => count.resolve(12));
    expect(screen.queryByText("à revoir")).toBeNull();
    await act(async () =>
      history.resolve({
        data: { results: [{ id: 1, xp_amount: 5, activity_type: "quiz_correct", description: "x", created_at: "2026-11-29T09:00:00Z" }] },
      }),
    );
    const note = await screen.findByText("à revoir");
    const list = screen.getByRole("list", { name: "Recent XP" });
    expect(list.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("appears below the history when the history arrives first", async () => {
    const history = deferred();
    const count = deferred();
    setup({ history: history.promise, mistakes: count.promise });
    renderPage();
    await label();
    await act(async () => history.resolve({ data: { results: [] } }));
    expect(screen.queryByText("à revoir")).toBeNull();
    await act(async () => count.resolve(3));
    const note = await screen.findByText("à revoir");
    const heading = screen.getByRole("heading", { name: "Recent XP" });
    expect(heading.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("still appears when the history fails", async () => {
    setup({ history: Promise.reject(new Error("down")), mistakes: Promise.resolve(2) });
    renderPage();
    expect(await screen.findByText("à revoir")).toBeInTheDocument();
  });

  it("French: one mistake is singular", async () => {
    await i18n.changeLanguage("fr");
    setup({ mistakes: Promise.resolve(1) });
    renderPage();
    expect(await screen.findByRole("link", { name: "Une erreur t'attend dans ton carnet d'erreurs" })).toBeInTheDocument();
  });

  it("French treats 0 and 1 as singular, English only 1", () => {
    const fr = i18n.getFixedT("fr");
    const en = i18n.getFixedT("en");
    expect(fr("progress.mistakes.waiting", { count: 0, n: "zéro" })).toBe("zéro erreur t'attend dans ton carnet d'erreurs");
    expect(fr("progress.mistakes.waiting", { count: 2, n: "deux" })).toBe("deux erreurs t'attendent dans ton carnet d'erreurs");
    expect(en("progress.mistakes.waiting", { count: 0, n: "zero" })).toBe("zero mistakes are waiting in your mistake journal");
    expect(fr("progress.marks.more", { count: 0, n: "zéro" })).toBe(fr("progress.marks.more_one", { n: "zéro" }));
  });
});

describe("Progress: secondary requests fail quietly", () => {
  it("the history fails: no history section, no error", async () => {
    setup({ history: Promise.reject(new Error("down")) });
    renderPage();
    await label();
    await waitFor(() => expect(api.getXPHistory).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Recent XP" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the trend fails: the page renders without 'this week', and Recent activity says so", async () => {
    setup({ trend: Promise.reject(new Error("down")) });
    renderPage();
    const box = within(await label());
    expect(box.getByText("120 XP")).toBeInTheDocument();
    await waitFor(() => expect(api.getTrendReport).toHaveBeenCalled());
    expect(screen.queryByText(/this week/)).toBeNull();
    await screen.findByRole("heading", { name: "Badges" });
    // Not known is not "none".
    const recent = within(screen.getByTestId("progress-recent"));
    expect(recent.getByRole("alert")).toHaveTextContent("Your recent activity could not be loaded.");
    expect(recent.queryByText("No recent activity")).toBeNull();
  });

  it("the open mistakes count fails: no journal line, no error", async () => {
    setup({ mistakes: Promise.reject(new Error("down")) });
    renderPage();
    await label();
    await waitFor(() => expect(api.getOpenMistakeCount).toHaveBeenCalled());
    expect(screen.queryByText("à revoir")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Progress: loading and errors", () => {
  it("shows the title and one loading line while loading", () => {
    api.getStats.mockImplementation(() => new Promise(() => {}));
    api.getBadges.mockImplementation(() => new Promise(() => {}));
    api.getLeaderboard.mockImplementation(() => new Promise(() => {}));
    api.getXPHistory.mockImplementation(() => new Promise(() => {}));
    api.getTrendReport.mockImplementation(() => new Promise(() => {}));
    api.getOpenMistakeCount.mockImplementation(() => new Promise(() => {}));
    api.getKnownWords.mockImplementation(() => new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Progress" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading your progress");
  });

  it("announces loading once, as one status line", () => {
    for (const f of Object.values(api)) f.mockImplementation(() => new Promise(() => {}));
    renderPage();
    const regions = screen.getAllByRole("status");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveTextContent("Loading your progress");
    expect(regions[0].closest("[aria-busy='true']")).toBeNull();
  });

  it("a primary request fails: one message and a retry button", async () => {
    setup();
    api.getBadges.mockImplementationOnce(() => Promise.reject(new Error("down")));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your progress could not be loaded.");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await label()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    // Focus goes to the page's title, not the document body.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("the stats fail: the message and Retry; a failed retry puts focus on the message", async () => {
    setup();
    api.getStats.mockImplementation(() => Promise.reject(new Error("down")));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your progress could not be loaded.");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveFocus());
    expect(api.getStats).toHaveBeenCalledTimes(2);
  });

  it("the leaderboard fails: the message and Retry", async () => {
    setup();
    api.getLeaderboard.mockImplementationOnce(() => Promise.reject(new Error("down")));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your progress could not be loaded.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByTestId("progress-label")).toBeNull();
  });
});

describe("Progress: the page as a whole", () => {
  it("declares the sky at its route", () => {
    expect(shellRoute("progress")).toEqual({ element: "<Surface sky><Progress /></Surface>", inGroup: false });
  });

  it("the stat cards share one height side by side, and keep their own on a phone", async () => {
    setup();
    const { unmount } = renderPage();
    const grid = await label();
    expect(grid).toHaveClass("grid", "sm:auto-rows-fr", "sm:grid-cols-3");
    expect(grid).not.toHaveClass("auto-rows-fr");
    unmount();

    const { next_level: _n, xp_to_next_level: _x, ...rest } = STATS;
    setup({ stats: rest });
    renderPage();
    const two = await label();
    expect(two).toHaveClass("sm:auto-rows-fr", "sm:grid-cols-2");
    expect(two).not.toHaveClass("auto-rows-fr");
    expect(two).not.toHaveClass("sm:grid-cols-3");
  });

  it("each section is a glass panel on the sky", async () => {
    setup({
      history: [{ id: 1, xp_amount: 5, activity_type: "quiz_correct", description: "x", created_at: "2026-11-29T09:00:00Z" }],
    });
    const { container } = renderPage();
    await label();
    expect(marks().closest("section")).toHaveClass("glass");
    expect((await screen.findByRole("list", { name: "Recent XP" })).closest("section")).toHaveClass("glass");
    expect(container.querySelector(".bg-sheet")).toBeNull();
  });

  it("names the notebook from the username, truncated on one line", async () => {
    auth.user = { username: "abcdefghijklmnopqrstuvwxyz1234" };
    setup();
    renderPage();
    await label();
    const owner = screen.getByText("abcdefghijklmnopqrstuvwxyz1234's notebook");
    expect(owner).toHaveClass("truncate");
  });

  it("shows the recent XP history with the French date at the start of each row", async () => {
    setup({
      history: [
        { id: 1, xp_amount: 25, activity_type: "quiz_perfect", description: "x", created_at: "2026-11-29T10:00:00Z" },
        { id: 2, xp_amount: 5, activity_type: "quiz_correct", description: "x", created_at: "2026-11-29T09:00:00Z" },
      ],
    });
    renderPage();
    await label();
    const list = screen.getByRole("list", { name: "Recent XP" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Quiz, perfect score");
    expect(rows[0]).toHaveTextContent("+25 XP");
    expect(within(rows[0]).getByText("dim. 29 nov.").closest("[lang]")).toHaveAttribute("lang", "fr");
  });

  it("translates prefixed activity types in French and keeps the server label for an unknown one", async () => {
    await i18n.changeLanguage("fr");
    const at = "2026-11-29T09:00:00Z";
    setup({
      history: [
        { id: 1, xp_amount: 4, activity_type: "mini_game_memory", description: "Mini Game Memory", created_at: at },
        { id: 2, xp_amount: 30, activity_type: "exam_CO_practice", description: "Exam Co Practice", created_at: at },
        { id: 3, xp_amount: 20, activity_type: "grammar_diagnostic", description: "Grammar Diagnostic", created_at: at },
        { id: 4, xp_amount: 1, activity_type: "mystery_thing", description: "Mystery Thing", created_at: at },
      ],
    });
    renderPage();
    await label();
    const rows = within(screen.getByRole("list", { name: "XP récents" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Mini-jeu");
    expect(rows[0]).not.toHaveTextContent("Memory");
    expect(rows[1]).toHaveTextContent("Examen : compréhension orale");
    expect(rows[2]).toHaveTextContent("Diagnostic de grammaire");
    expect(rows[3]).toHaveTextContent("Mystery Thing");
  });

  it("translates prefixed activity types in English", async () => {
    const at = "2026-11-29T09:00:00Z";
    setup({
      history: [
        { id: 1, xp_amount: 4, activity_type: "mini_game_word_scramble", description: "x", created_at: at },
        { id: 2, xp_amount: 30, activity_type: "exam_EO_mock", description: "x", created_at: at },
        { id: 3, xp_amount: 20, activity_type: "grammar_drill", description: "x", created_at: at },
      ],
    });
    renderPage();
    await label();
    const rows = within(screen.getByRole("list", { name: "Recent XP" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Mini game: word scramble");
    expect(rows[1]).toHaveTextContent("Exam: speaking");
    expect(rows[2]).toHaveTextContent("Grammar drill");
  });

  it("has no emoji anywhere", async () => {
    setup({
      mistakes: Promise.resolve(3),
      history: [{ id: 1, xp_amount: 5, activity_type: "quiz_correct", description: "x", created_at: "2026-11-29T09:00:00Z" }],
    });
    const { container } = renderPage();
    await screen.findByText("à revoir");
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
