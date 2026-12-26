import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import { ToastProvider } from "../../contexts/ToastContext";
import { isExamPath, tellNewBadges } from "../../lib/newBadges";
import { shellRoutes } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getNewBadges: vi.fn(), markBadgesAnnounced: vi.fn() }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock("../../api/gamification", () => api);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import BadgeMoment from "../BadgeMoment";

const FIRST = { id: 11, name: "First Quiz", icon: "trophy", criteria_type: "quizzes_completed", criteria_value: 1 };
const PERFECT = { id: 12, name: "Perfect Score", icon: "star", criteria_type: "perfect_quizzes", criteria_value: 1 };
const WEEK = { id: 13, name: "Week Warrior", icon: "flame", criteria_type: "streak_days", criteria_value: 7 };

// The server: what each learner has not been shown yet.
let waiting;
const router = {};
function Navigator() {
  const navigate = useNavigate();
  useEffect(() => {
    router.go = navigate;
  }, [navigate]);
  return null;
}
const app = () => (
  <MemoryRouter initialEntries={["/today"]}>
    <ToastProvider>
      <Navigator />
      <button type="button">Check</button>
      <BadgeMoment />
    </ToastProvider>
  </MemoryRouter>
);
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = async () => {
  const view = render(app());
  await settle();
  return view;
};
const earn = async (...badges) => {
  waiting.push(...badges);
  act(() => tellNewBadges(new Headers({ "X-New-Badges": "1" })));
  await settle();
};
const message = () => screen.queryByRole("link", { name: /badge/ });
const tabIs = (state) => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
};

describe("BadgeMoment", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    auth.user = { id: 1, username: "camille" };
    waiting = [];
    api.getNewBadges.mockReset().mockImplementation(() => Promise.resolve({ data: { badges: [...waiting] } }));
    api.markBadgesAnnounced.mockReset().mockImplementation((ids) => {
      waiting = waiting.filter((b) => !ids.includes(b.id));
      return Promise.resolve({ data: { announced: ids.length } });
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    delete document.visibilityState;
    await i18n.changeLanguage("en");
  });

  it("looks once after the start, and not again without a sign of a new badge", async () => {
    await start();
    await pass(60_000);
    expect(api.getNewBadges).toHaveBeenCalledTimes(1);
    expect(message()).toBeNull();
    expect(api.markBadgesAnnounced).not.toHaveBeenCalled();
  });

  it("shows a badge earned while the app was closed", async () => {
    waiting = [FIRST];
    await start();
    expect(message()).toHaveTextContent("First quiz");
    expect(message()).toHaveTextContent("New badge earned.");
  });

  it("shows a badge as it is earned, with its own mark, and tells the server once", async () => {
    await start();
    await earn(WEEK);
    expect(message()).toHaveTextContent("Week warrior");
    expect(message().querySelector("svg")).toHaveTextContent("7 j.");
    expect(message()).toHaveAttribute("href", "/progress#progress-marks");
    expect(document.body).not.toHaveTextContent("flame");
    expect(api.markBadgesAnnounced.mock.calls).toEqual([[[13]]]);
  });

  it("is in the learner's interface language", async () => {
    await i18n.changeLanguage("fr");
    await start();
    await earn(FIRST);
    expect(message()).toHaveTextContent("Premier quiz");
    expect(message()).toHaveTextContent("Nouveau badge obtenu.");
    expect(screen.getByRole("status")).toHaveTextContent(/^Nouveau badge.: Premier quiz$/);
  });

  it("a badge the app has no name for keeps the server's", async () => {
    await start();
    await earn({ ...FIRST, name: "Early Bird", criteria_value: 3 });
    expect(message()).toHaveTextContent("Early Bird");
  });

  it("puts several in one message", async () => {
    await start();
    await earn(FIRST, PERFECT, WEEK);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(message()).toHaveTextContent("First quiz, Perfect score and Week warrior");
    expect(message()).toHaveTextContent("3 new badges earned.");
    expect(api.markBadgesAnnounced.mock.calls).toEqual([[[11, 12, 13]]]);
  });

  it("stays eight seconds", async () => {
    await start();
    await earn(FIRST);
    await pass(7900);
    expect(message()).not.toBeNull();
    await pass(200);
    expect(message()).toBeNull();
  });

  it("stays while it is pointed at or has the focus", async () => {
    await start();
    await earn(FIRST);
    fireEvent.pointerEnter(message().parentElement);
    await pass(20_000);
    expect(message()).not.toBeNull();
    fireEvent.pointerLeave(message().parentElement);
    act(() => message().focus());
    await pass(20_000);
    expect(message()).not.toBeNull();
    act(() => message().blur());
    await pass(8100);
    expect(message()).toBeNull();
  });

  it("can be closed, and goes when its link is followed", async () => {
    await start();
    await earn(FIRST);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(message()).toBeNull();
    await earn(PERFECT);
    fireEvent.click(message());
    expect(message()).toBeNull();
  });

  it("is announced politely, once, and leaves the focus where it is", async () => {
    await start();
    const check = screen.getByRole("button", { name: "Check" });
    check.focus();
    const region = screen.getByRole("status");
    await earn(FIRST);
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent(/^New badge: First quiz$/);
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).not.toContainElement(message());
    expect(check).toHaveFocus();
  });

  it("a badge earned while a message is open comes after it", async () => {
    await start();
    await earn(FIRST);
    await earn(PERFECT);
    expect(message()).toHaveTextContent("First quiz");
    expect(message()).not.toHaveTextContent("Perfect score");
    expect(api.markBadgesAnnounced.mock.calls).toEqual([[[11]]]);
    await pass(8100);
    expect(message()).toHaveTextContent("Perfect score");
    expect(api.markBadgesAnnounced.mock.calls).toEqual([[[11]], [[12]]]);
  });

  it("a sign that comes while it is looking makes it look again", async () => {
    let answer;
    api.getNewBadges.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(app());
    await earn(FIRST);
    expect(api.getNewBadges).toHaveBeenCalledTimes(1);
    answer({ data: { badges: [] } });
    await settle();
    expect(message()).toHaveTextContent("First quiz");
  });

  describe("an exam", () => {
    const EXAM = "/exam-prep/CE/exam/91";

    it("is told by its address: the app's own exam pages, and no other", () => {
      const paths = shellRoutes().map((r) => r.path);
      const exam = paths.filter((path) => isExamPath(`/${path}`));
      expect(exam.sort()).toEqual(["exam-prep/:section/exam/:sessionId", "exam-prep/:section/exam/start"]);
    });

    it("holds the message until the learner has left, then shows all in one", async () => {
      await start();
      act(() => router.go(EXAM));
      await earn(FIRST);
      await earn(PERFECT);
      await pass(60_000);
      expect(message()).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent(/^$/);
      expect(api.markBadgesAnnounced).not.toHaveBeenCalled();
      act(() => router.go("/exam-prep"));
      await settle();
      expect(message()).toHaveTextContent("First quiz and Perfect score");
      expect(api.markBadgesAnnounced.mock.calls).toEqual([[[11, 12]]]);
    });

    it("takes an open message off the screen, and gives it back after", async () => {
      await start();
      await earn(FIRST);
      act(() => router.go(EXAM));
      expect(message()).toBeNull();
      await pass(60_000);
      act(() => router.go("/exam-prep/CE"));
      expect(message()).toHaveTextContent("First quiz");
    });

    it("training and practice exercises are not an exam", async () => {
      await start();
      act(() => router.go("/exam-prep/EE/training/7"));
      await earn(FIRST);
      expect(message()).not.toBeNull();
    });
  });

  describe("a tab in the background", () => {
    it("neither shows nor marks a badge until it is looked at", async () => {
      await start();
      tabIs("hidden");
      await earn(FIRST);
      await pass(60_000);
      expect(message()).toBeNull();
      expect(api.markBadgesAnnounced).not.toHaveBeenCalled();
      tabIs("visible");
      await settle();
      expect(message()).toHaveTextContent("First quiz");
      expect(api.markBadgesAnnounced).toHaveBeenCalledTimes(1);
    });

    it("keeps an open message for when the learner is back", async () => {
      await start();
      await earn(FIRST);
      tabIs("hidden");
      await pass(60_000);
      tabIs("visible");
      expect(message()).not.toBeNull();
      await pass(8100);
      expect(message()).toBeNull();
    });
  });

  describe("when the server cannot be reached", () => {
    it("a look that fails says nothing, and the next one finds the badge", async () => {
      api.getNewBadges.mockRejectedValueOnce(new Error("network"));
      await start();
      expect(message()).toBeNull();
      await earn(FIRST);
      expect(message()).toHaveTextContent("First quiz");
    });

    it.each([
      ["online again", () => act(() => window.dispatchEvent(new Event("online")))],
      ["looked at again", () => { tabIs("hidden"); tabIs("visible"); }],
    ])("a look that failed is made again when the page is %s, and not after it worked", async (_, back) => {
      waiting = [FIRST];
      api.getNewBadges.mockRejectedValueOnce(new Error("network"));
      await start();
      await pass(60_000);
      expect(api.getNewBadges).toHaveBeenCalledTimes(1);
      back();
      await settle();
      expect(message()).toHaveTextContent("First quiz");
      back();
      await settle();
      expect(api.getNewBadges).toHaveBeenCalledTimes(2);
    });

    it("asks once for each return, however long the server is away", async () => {
      api.getNewBadges.mockRejectedValue(new Error("network"));
      await start();
      tabIs("hidden");
      await settle();
      expect(api.getNewBadges).toHaveBeenCalledTimes(1);
      tabIs("visible");
      await pass(60_000);
      expect(api.getNewBadges).toHaveBeenCalledTimes(2);
    });

    it("a badge shown but not marked is not shown twice on this page, and is marked again", async () => {
      api.markBadgesAnnounced.mockRejectedValueOnce(new Error("network"));
      await start();
      await earn(FIRST);
      await pass(8100);
      await earn(PERFECT);
      expect(message()).toHaveTextContent("Perfect score");
      expect(message()).not.toHaveTextContent("First quiz");
      expect(api.markBadgesAnnounced.mock.calls.flat(2).sort()).toEqual([11, 11, 12]);
    });

    it("an answer without the list is no badge", async () => {
      api.getNewBadges.mockResolvedValue({ data: {} });
      await start();
      expect(message()).toBeNull();
    });
  });

  describe("another learner", () => {
    it("sees nothing of the first one: not the open message, nor one still waiting", async () => {
      const view = await start();
      await earn(FIRST);
      await earn(PERFECT);
      auth.user = null;
      view.rerender(app());
      expect(message()).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent(/^$/);
      waiting = [];
      auth.user = { id: 2, username: "noor" };
      view.rerender(app());
      await pass(20_000);
      expect(message()).toBeNull();
      expect(api.getNewBadges).toHaveBeenCalledTimes(4);
    });

    it("does not get an answer that was on its way for the first", async () => {
      let answer;
      api.getNewBadges.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      const view = render(app());
      auth.user = { id: 2, username: "noor" };
      view.rerender(app());
      await settle();
      answer({ data: { badges: [FIRST] } });
      await settle();
      expect(message()).toBeNull();
    });

    it("who signed in from another tab: this one shows and marks nothing of theirs", async () => {
      const tokenOf = (id) => `e30.${btoa(JSON.stringify({ user_id: String(id) }))}.sig`;
      localStorage.setItem("access_token", tokenOf(1));
      await start();
      localStorage.setItem("access_token", tokenOf(2));
      await earn(FIRST);
      expect(message()).toBeNull();
      expect(api.markBadgesAnnounced).not.toHaveBeenCalled();
    });
  });

  it("asks nothing when nobody is signed in", async () => {
    auth.user = null;
    await start();
    act(() => tellNewBadges(new Headers({ "X-New-Badges": "1" })));
    await settle();
    expect(api.getNewBadges).not.toHaveBeenCalled();
  });
});
