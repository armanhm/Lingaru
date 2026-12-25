import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

const authValue = {
  user: { username: "camille", first_name: "Camille", target_language: "fr", mode: "general", preferences: {} },
  refreshUser: vi.fn(),
};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

const getToday = vi.fn();
const getHome = vi.fn();
const getReviewSummary = vi.fn();
vi.mock("../../api/core", () => ({
  getToday: (...args) => getToday(...args),
  getHome: (...args) => getHome(...args),
  answerToday: vi.fn(),
  sendFeedback: vi.fn(),
  saveInterests: vi.fn(),
  getReviewSummary: (...args) => getReviewSummary(...args),
  startReview: vi.fn(),
  listFollowUps: vi.fn(() => Promise.resolve({ data: { followups: [], remaining: 10 } })),
  askFollowUp: vi.fn(),
  getFollowUp: vi.fn(),
  answerFollowUp: vi.fn(),
  sendPractice: vi.fn(),
  getPractice: vi.fn(),
}));
vi.mock("../../components/AudioPlayButton", () => ({ default: () => null }));

import Today from "../Today";
import { homeData } from "../../test/todayData";

const SESSION = {
  id: 42,
  date: "2026-12-22",
  status: "full",
  minutes: 8,
  interests_set: true,
  article: null,
  weather: null,
  items: [],
  practice: [],
  examples: [],
  targets: [],
  returning_mistakes: 0,
  steps: [],
};

const HOME = {
  ...homeData(),
  date: "2026-12-22",
  daily_goal: { goal_minutes: 15, estimated_minutes: 5, activities_today: 2, goal_reached: false },
  rhythm: {
    streak: 3,
    longest_streak: 5,
    srs_due: 2,
    core_review: { due: 4, next_due_at: null, has_practised: true, open_review_id: null },
    week_xp: 60,
    week_days: [{ date: "2026-12-22", active: true, xp: 15 }],
  },
  daily_pick: { kind: "word", headword: "emprunter", meaning: "to borrow", reason: "new_word", saved_to_srs: false },
  readiness: { kind: "points", weakest: [] },
  quick_ask: { suggestions: [], agents: [] },
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
  authValue.user = {
    username: "camille",
    first_name: "Camille",
    target_language: "fr",
    mode: "general",
    preferences: {},
  };
  getToday.mockResolvedValue({ data: SESSION });
  getHome.mockResolvedValue({ data: HOME });
  getReviewSummary.mockResolvedValue({
    data: { due: 4, next_due_at: null, has_practised: true, open_review_id: null },
  });
});

describe("Today, customized", () => {
  it("opens the Customize drawer from the header button", async () => {
    render(
      <MemoryRouter>
        <Today />
      </MemoryRouter>,
    );
    const btn = await screen.findByRole("button", { name: "Customize" });
    fireEvent.click(btn);
    expect(screen.getByRole("dialog", { name: "Customize Today" })).toBeInTheDocument();
  });

  const board = async () => {
    render(
      <MemoryRouter>
        <Today />
      </MemoryRouter>,
    );
    await screen.findByRole("region", { name: "Flashcards" });
    return [...document.querySelectorAll("[data-slot]")].map((el) => el.dataset.slot);
  };

  it("keeps the learner's order, with the session always there, right after the path when that leads", async () => {
    authValue.user.preferences = {
      today_widgets: { order: ["flashcards", "days", "tcf", "path"], hidden: ["compass", "word_of_day", "path", "quick_ask"] },
    };
    expect(await board()).toEqual(["session", "flashcards", "days", "tcf"]);
  });

  it("a card hidden before the dashboard stays hidden under its new name", async () => {
    authValue.user.preferences = {
      today_widgets: {
        order: ["word_of_day", "rhythm", "daily_goal", "readiness", "quick_ask"],
        hidden: ["rhythm", "daily_goal", "quick_ask"],
      },
    };
    const cards = await board();
    expect(cards).not.toContain("days");
    expect(cards).toEqual(expect.arrayContaining(["path", "session", "compass", "word_of_day", "tcf", "flashcards"]));
  });
});
