import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

const api = vi.hoisted(() => ({
  getStats: vi.fn(),
  getBadges: vi.fn(),
  getLeaderboard: vi.fn(),
  getXPHistory: vi.fn(),
  getTrendReport: vi.fn(),
  getOpenMistakeCount: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { username: "camille" } }));

vi.mock("../../api/gamification", () => ({
  getStats: api.getStats,
  getBadges: api.getBadges,
  getLeaderboard: api.getLeaderboard,
  getXPHistory: api.getXPHistory,
  getTrendReport: api.getTrendReport,
}));
vi.mock("../../api/progress", () => ({ getOpenMistakeCount: api.getOpenMistakeCount }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import Progress from "../Progress";

const ok = (data) => Promise.resolve({ data });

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
} = {}) {
  api.getStats.mockImplementation(() => ok(stats));
  api.getBadges.mockImplementation(() => ok(badges));
  api.getLeaderboard.mockImplementation(() => ok({ count: board.length, results: board }));
  api.getXPHistory.mockImplementation(() => ok({ results: history }));
  api.getTrendReport.mockImplementation(() => trend);
  api.getOpenMistakeCount.mockImplementation(() => mistakes);
}

function renderPage() {
  return render(
    <MemoryRouter>
      <Progress />
    </MemoryRouter>,
  );
}

const label = () => screen.findByTestId("progress-label");
const marks = () => screen.getByRole("list", { name: /marks/i });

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
    expect(box.getAllByText("0").length).toBeGreaterThan(0);
    expect(screen.getByText("0 of 10")).toBeInTheDocument();
    const list = marks();
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list.querySelectorAll("svg circle")).toHaveLength(3);
  });

  it("top level: no detail line under the level", async () => {
    setup({ stats: { ...STATS, total_xp: 12000, next_level: null, xp_to_next_level: null } });
    renderPage();
    const box = within(await label());
    expect(box.getByText("Expert")).toBeInTheDocument();
    expect(box.queryByText(/XP to/)).toBeNull();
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
  it("says 'all time' in the margin", async () => {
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
  it("12 open mistakes: 'à revoir' in the margin and a link to the journal", async () => {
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

describe("Progress: secondary requests fail quietly", () => {
  it("the trend fails: the page renders without 'this week'", async () => {
    setup({ trend: Promise.reject(new Error("down")) });
    renderPage();
    const box = within(await label());
    expect(box.getByText("120 XP")).toBeInTheDocument();
    await waitFor(() => expect(api.getTrendReport).toHaveBeenCalled());
    expect(screen.queryByText(/this week/)).toBeNull();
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
  it("shows the title and keeps the rhythm while loading", () => {
    api.getStats.mockImplementation(() => new Promise(() => {}));
    api.getBadges.mockImplementation(() => new Promise(() => {}));
    api.getLeaderboard.mockImplementation(() => new Promise(() => {}));
    api.getXPHistory.mockImplementation(() => new Promise(() => {}));
    api.getTrendReport.mockImplementation(() => new Promise(() => {}));
    api.getOpenMistakeCount.mockImplementation(() => new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Progress" })).toBeInTheDocument();
    expect(screen.getByTestId("progress-loading")).toHaveAttribute("aria-busy", "true");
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
  });
});

describe("Progress: the page as a whole", () => {
  it("names the notebook from the username, truncated on one line", async () => {
    auth.user = { username: "abcdefghijklmnopqrstuvwxyz1234" };
    setup();
    renderPage();
    await label();
    const owner = screen.getByText("abcdefghijklmnopqrstuvwxyz1234's notebook");
    expect(owner).toHaveClass("truncate");
  });

  it("shows the recent XP history with the French date in the margin", async () => {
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
