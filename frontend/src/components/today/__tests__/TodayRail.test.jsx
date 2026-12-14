import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";

const authValue = { user: { username: "camille", target_language: "fr", tcf_exam_date: null } };
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../../api/gamification", () => ({ getStats: vi.fn() }));
vi.mock("../../../api/progress", () => ({ getSRSDueCards: vi.fn() }));
vi.mock("../../../api/content", async (importOriginal) => ({
  ...(await importOriginal()),
  getRandomVocabulary: vi.fn(),
}));
vi.mock("../../../api/core", () => ({ startReview: vi.fn() }));
vi.mock("../../AudioPlayButton", () => ({ default: () => null }));

import { TodayRail } from "../TodayRail";
import { PlanPanel } from "../PlanPanel";
import { FocusPanel } from "../FocusPanel";
import { ExamPanel } from "../ExamPanel";
import { getStats } from "../../../api/gamification";
import { getSRSDueCards } from "../../../api/progress";
import { getRandomVocabulary } from "../../../api/content";

const ARTICLE = { id: 1, title: "Le marché du matin" };
const TARGETS = [
  { key: "g.subj", label_fr: "le subjonctif présent", label_en: "the present subjunctive", kind: "grammar" },
  { key: "g.passer", label_fr: "passer avec être", label_en: "passer with être", kind: "grammar" },
];
const open = (id, kind) => ({ id, kind, prompt: "P", answer: null });
const sent = (id, kind) => ({ id, kind, prompt: "P", answer: { status: "pending" } });

function wrap(ui) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

// Elements in the order given, each after the one before.
function expectInOrder(elements) {
  for (let i = 1; i < elements.length; i += 1) {
    expect(elements[i - 1].compareDocumentPosition(elements[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
}

beforeEach(async () => {
  authValue.user.tcf_exam_date = null;
  getStats.mockReset();
  getStats.mockResolvedValue({ data: { current_streak: 5 } });
  getSRSDueCards.mockReset();
  getSRSDueCards.mockResolvedValue({ data: { cards: [], count: 12 } });
  getRandomVocabulary.mockReset();
  getRandomVocabulary.mockResolvedValue({ data: { french: "flâner", english: "to stroll" } });
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TodayRail", () => {
  it("the rail holds plan, focus, streak and cards, exam, word in order", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 13, 10));
    authValue.user.tcf_exam_date = "2027-01-29";
    wrap(
      <TodayRail
        plan={<PlanPanel article={ARTICLE} answered={0} total={3} />}
        targets={TARGETS}
        returningMistakes={2}
      />,
    );
    const rail = screen.getByRole("complementary", { name: "Your day" });
    const word = await within(rail).findByRole("region", { name: "Word of the day" });
    const streak = within(rail).getByRole("region", { name: "Streak" });
    const cards = within(rail).getByRole("link", { name: /Flashcards due/ });
    expectInOrder([
      within(rail).getByRole("region", { name: "Today's plan" }),
      within(rail).getByRole("region", { name: "Practising today" }),
      streak,
      cards,
      within(rail).getByRole("region", { name: "TCF exam" }),
      word,
    ]);
    // Streak and flashcards share one row.
    expect(streak.parentElement).toBe(cards.parentElement);
  });

  it("the rail is sticky on wide screens only when it fits", async () => {
    let railHeight = 500;
    let observed = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback) {
          this.callback = callback;
          observed.push(this);
        }
        observe() {}
        disconnect() {}
      },
    );
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function offset() {
      return this.tagName === "ASIDE" ? railHeight : 0;
    });
    vi.stubGlobal("innerHeight", 800);
    const notify = () => act(() => observed.forEach((o) => o.callback([])));

    wrap(<TodayRail plan={<PlanPanel article={ARTICLE} answered={0} total={3} />} targets={[]} returningMistakes={0} />);
    const rail = screen.getByRole("complementary", { name: "Your day" });
    await screen.findByRole("region", { name: "Word of the day" });
    notify();
    expect(rail).toHaveClass("lg:sticky");
    expect(rail).toHaveAttribute("data-sticky", "true");

    // Taller than the visible height minus the margins: it scrolls with the page.
    railHeight = 790;
    notify();
    expect(rail).not.toHaveClass("lg:sticky");
    expect(rail).toHaveAttribute("data-sticky", "false");

    railHeight = 600;
    notify();
    expect(rail).toHaveClass("lg:sticky");
    height.mockRestore();
  });

  it("is never sticky before it can be measured", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    wrap(<TodayRail plan={null} targets={[]} returningMistakes={0} />);
    expect(screen.getByRole("complementary", { name: "Your day" })).not.toHaveClass("lg:sticky");
  });
});

describe("PlanPanel", () => {
  it("the plan marks the current step and shows progress", () => {
    wrap(
      <PlanPanel article={ARTICLE} answered={3} total={8} practice={[open("w1", "write"), open("s1", "speak")]} />,
    );
    const plan = screen.getByRole("region", { name: "Today's plan" });
    // Read is done (a question is answered), the questions are not: 1 of 4.
    expect(within(plan).getByRole("progressbar", { name: "Your progress today" })).toHaveAttribute("aria-valuenow", "25");
    const rows = within(within(plan).getByRole("list", { name: "Today's plan" })).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent)).toEqual([
      "Read the article2 min",
      "Quick questions3 of 8",
      "Write a few lines5 min",
      "Speak for a minute1 min",
    ]);
    expect(rows.map((li) => li.getAttribute("aria-current"))).toEqual([null, "step", null, null]);
  });

  it("starts at reading, moves on to the practice, and marks nothing once everything is done", () => {
    const view = wrap(<PlanPanel article={ARTICLE} answered={0} total={3} practice={[open("w1", "write")]} />);
    let rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    view.unmount();

    const next = wrap(
      <PlanPanel article={ARTICLE} answered={3} total={3} practice={[open("w1", "write"), sent("s1", "speak")]} />,
    );
    rows = screen.getAllByRole("listitem");
    expect(rows.map((li) => li.getAttribute("aria-current"))).toEqual([null, null, "step", null]);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "75");
    next.unmount();

    wrap(
      <PlanPanel
        article={ARTICLE}
        answered={3}
        total={3}
        practice={[{ ...open("w1", "write"), answer: { status: "skipped" } }]}
        done
      />,
    );
    rows = screen.getAllByRole("listitem").filter((li) => li.closest("ul[aria-labelledby]"));
    expect(rows.every((li) => !li.hasAttribute("aria-current"))).toBe(true);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("counts reading done once a practice answer is in, when the session has no questions", () => {
    wrap(<PlanPanel article={ARTICLE} answered={0} total={0} practice={[sent("w1", "write"), open("s1", "speak")]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((li) => li.getAttribute("aria-current"))).toEqual([null, null, "step"]);
  });
});

describe("FocusPanel", () => {
  it("focus shows target chips and the came-back line only when > 0", async () => {
    const view = wrap(<FocusPanel targets={TARGETS} returningMistakes={2} />);
    const panel = screen.getByRole("region", { name: "Practising today" });
    const chips = within(panel).getAllByRole("listitem");
    expect(chips.map((li) => li.textContent)).toEqual(["le subjonctif présent", "passer avec être"]);
    expect(chips[0]).toHaveAttribute("lang", "fr");
    expect(within(panel).getByText("2 old mistakes came back.")).toBeInTheDocument();
    view.unmount();

    const one = wrap(<FocusPanel targets={TARGETS} returningMistakes={1} />);
    expect(screen.getByText("1 old mistake came back.")).toBeInTheDocument();
    one.unmount();

    const none = wrap(<FocusPanel targets={TARGETS} returningMistakes={0} />);
    expect(screen.getByRole("region", { name: "Practising today" })).not.toHaveTextContent(/came back/);
    none.unmount();

    // Only the line: no chips.
    const lineOnly = wrap(<FocusPanel targets={[]} returningMistakes={3} />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText("3 old mistakes came back.")).toBeInTheDocument();
    lineOnly.unmount();

    // Nothing to show: hidden.
    const empty = wrap(<FocusPanel targets={[{ key: "x", label_fr: "", kind: "vocab" }]} returningMistakes={0} />);
    expect(screen.queryByRole("region", { name: "Practising today" })).not.toBeInTheDocument();
    empty.unmount();

    await i18n.changeLanguage("fr");
    wrap(<FocusPanel targets={TARGETS} returningMistakes={2} />);
    expect(screen.getByRole("region", { name: "Au programme aujourd'hui" })).toBeInTheDocument();
    expect(screen.getByText("2 anciennes erreurs sont revenues.")).toBeInTheDocument();
  });
});

describe("ExamPanel", () => {
  it("exam panel shows days and hides without a date or when past", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 13, 22, 30));
    const view = wrap(<ExamPanel examDate="2027-01-29" />);
    const panel = screen.getByRole("region", { name: "TCF exam" });
    expect(panel).toHaveTextContent("47 days");
    expect(panel).toHaveClass("glass");
    view.unmount();

    const tomorrow = wrap(<ExamPanel examDate="2026-12-14" />);
    expect(screen.getByRole("region", { name: "TCF exam" })).toHaveTextContent("1 day");
    tomorrow.unmount();

    for (const examDate of [null, "", "2026-12-12"]) {
      const hidden = wrap(<ExamPanel examDate={examDate} />);
      expect(screen.queryByRole("region", { name: "TCF exam" })).not.toBeInTheDocument();
      hidden.unmount();
    }

    await i18n.changeLanguage("fr");
    wrap(<ExamPanel examDate="2027-01-29" />);
    expect(screen.getByRole("region", { name: "Examen TCF" })).toHaveTextContent("47 jours");
  });
});
