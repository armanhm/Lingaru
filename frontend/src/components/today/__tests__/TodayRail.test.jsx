import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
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
import { MobilePlanBar } from "../MobilePlanBar";
import { PlanPanel } from "../PlanPanel";
import { FocusPanel } from "../FocusPanel";
import { RailStats } from "../RailStats";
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
  getRandomVocabulary.mockResolvedValue({
    data: { french: "flâner", english: "to stroll", pronunciation: "flɑ.ne", example: "J'aime flâner le soir." },
  });
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TodayRail", () => {
  it("the rail holds plan, focus, the numbers (streak, cards, exam), word in order", async () => {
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
    const stats = within(rail).getByRole("region", { name: "Your numbers" });
    await within(stats).findByRole("link", { name: /Flashcards due/ });
    expectInOrder([
      within(rail).getByRole("region", { name: "Today's plan" }),
      within(rail).getByRole("region", { name: "Practising today" }),
      stats,
      word,
    ]);
    // Three numbers on the one panel, in this order.
    expect(within(stats).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "5days in a row",
      "12Flashcards due",
      "47days to the TCF exam",
    ]);
    // The word in the rail is compact: the word and its meaning, no example or pronunciation.
    expect(within(word).getByText("flâner")).toHaveAttribute("lang", "fr");
    expect(within(word).getByText("to stroll")).toBeInTheDocument();
    expect(within(word).queryByText("J'aime flâner le soir.")).not.toBeInTheDocument();
    expect(within(word).queryByText("/flɑ.ne/")).not.toBeInTheDocument();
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
    // It sticks 16 px below the floating header's room.
    expect(rail).toHaveClass("lg:sticky", "lg:top-[calc(var(--header-clearance)+1rem)]");
    expect(rail).toHaveAttribute("data-sticky", "true");

    // Taller than the visible height less 16 px above and 16 px below: it
    // scrolls with the page.
    railHeight = 769;
    notify();
    expect(rail).not.toHaveClass("lg:sticky");
    expect(rail).toHaveAttribute("data-sticky", "false");

    railHeight = 768;
    notify();
    expect(rail).toHaveClass("lg:sticky");
    height.mockRestore();
  });

  it("leaves out the scroll area's scroll padding (the header's and the menu's room) when it measures", () => {
    const observed = [];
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
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal("getComputedStyle", (el) =>
      el.dataset?.scroller ? { overflowY: "auto", scrollPaddingTop: "56px", scrollPaddingBottom: "88px" } : real(el),
    );
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function offset() {
      return this.tagName === "ASIDE" ? 624 : 0;
    });
    const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function client() {
      return this.dataset?.scroller ? 800 : 0;
    });
    wrap(
      <div data-scroller="true">
        <TodayRail plan={null} targets={[]} returningMistakes={0} />
      </div>,
    );
    act(() => observed.forEach((o) => o.callback([])));
    // 800 visible, less 56 behind the header and 88 behind the menu, less
    // 16 above and 16 below: 624.
    expect(screen.getByRole("complementary", { name: "Your day" })).toHaveAttribute("data-sticky", "true");
    height.mockImplementation(function offset() {
      return this.tagName === "ASIDE" ? 625 : 0;
    });
    act(() => observed.forEach((o) => o.callback([])));
    expect(screen.getByRole("complementary", { name: "Your day" })).toHaveAttribute("data-sticky", "false");
    for (const spy of [height, client]) spy.mockRestore();
  });

  it("opening a chip's detail never drops the stickiness; the open rail is bounded and scrolls itself", async () => {
    const user = userEvent.setup();
    let railHeight = 700;
    let extraHeight = 0;
    const observed = [];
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
      if (this.tagName === "ASIDE") return railHeight;
      return this.dataset?.railExtra !== undefined ? extraHeight : 0;
    });
    vi.stubGlobal("innerHeight", 800);
    const notify = () => act(() => observed.forEach((o) => o.callback([])));

    wrap(<TodayRail plan={null} targets={TARGETS} returningMistakes={0} />);
    const rail = screen.getByRole("complementary", { name: "Your day" });
    notify();
    expect(rail).toHaveAttribute("data-sticky", "true");
    expect(rail).not.toHaveClass("lg:overflow-y-auto");

    // With the card open the rail still fits the room (800 less 16 + 16):
    // sticky and not bounded, so no panel's shadow is clipped.
    await user.click(screen.getByRole("button", { name: "le subjonctif présent" }));
    railHeight = 760;
    extraHeight = 60;
    notify();
    expect(rail).toHaveAttribute("data-sticky", "true");
    expect(rail).not.toHaveClass("lg:overflow-y-auto");
    expect(rail).not.toHaveClass("lg:max-h-(--rail-room)");

    // A card that makes the rail taller than the room: it stays sticky,
    // bounded to the room, and scrolls on its own.
    railHeight = 860;
    extraHeight = 160;
    notify();
    expect(rail).toHaveAttribute("data-sticky", "true");
    expect(rail).toHaveClass("lg:sticky", "lg:overflow-y-auto", "lg:max-h-(--rail-room)");
    expect(rail.style.getPropertyValue("--rail-room")).toBe("768px");

    // Closed again: back to the plain sticky rail.
    await user.click(screen.getByRole("button", { name: "le subjonctif présent" }));
    railHeight = 700;
    extraHeight = 0;
    notify();
    expect(rail).toHaveAttribute("data-sticky", "true");
    expect(rail).not.toHaveClass("lg:overflow-y-auto");

    // A rail that does not fit even with the card closed still scrolls with the page.
    await user.click(screen.getByRole("button", { name: "le subjonctif présent" }));
    railHeight = 940;
    extraHeight = 160;
    notify();
    expect(rail).toHaveAttribute("data-sticky", "false");
    expect(rail).not.toHaveClass("lg:sticky");
    expect(rail).not.toHaveClass("lg:overflow-y-auto");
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
    // Read is done, and the current questions step counts 3 of 8: (1 + 3/8) / 4.
    expect(within(plan).getByRole("progressbar", { name: "Your progress today" })).toHaveAttribute("aria-valuenow", "34");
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

describe("RailStats", () => {
  it("shows the streak, the cards due as a link and the days to the exam, and leaves out what it lacks", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 13, 22, 30));
    const view = wrap(<RailStats streak={1} due={60} examDate="2026-12-14" />);
    const stats = screen.getByRole("region", { name: "Your numbers" });
    expect(stats).toHaveClass("glass");
    expect(within(stats).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "1day in a row",
      "50+Flashcards due",
      "1day to the TCF exam",
    ]);
    expect(within(stats).getByRole("link", { name: /Flashcards due/ })).toHaveAttribute("href", "/practice/srs");
    view.unmount();

    // No exam stat without a date, or once the day has passed.
    for (const examDate of [null, "", "2026-12-12"]) {
      const noExam = wrap(<RailStats streak={5} due={0} examDate={examDate} />);
      expect(screen.queryByText(/TCF/)).not.toBeInTheDocument();
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
      noExam.unmount();
    }

    // Nothing at all: hidden.
    const empty = wrap(<RailStats streak={null} due={null} examDate={null} />);
    expect(screen.queryByRole("region", { name: "Your numbers" })).not.toBeInTheDocument();
    empty.unmount();

    await i18n.changeLanguage("fr");
    wrap(<RailStats streak={5} due={null} examDate="2027-01-29" />);
    const fr = screen.getByRole("region", { name: "Tes chiffres" });
    expect(within(fr).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "5jours de suite",
      "47jours avant l'examen TCF",
    ]);
  });

  it("links streak to Progress, cards to SRS and exam to Report or Exam prep", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 13, 10));
    const view = wrap(<RailStats streak={5} due={4} examDate="2027-01-29" examTo="/report" />);
    expect(screen.getByRole("link", { name: /days in a row/ })).toHaveAttribute("href", "/progress");
    expect(screen.getByRole("link", { name: /Flashcards due/ })).toHaveAttribute("href", "/practice/srs");
    expect(screen.getByRole("link", { name: /days to the TCF exam/ })).toHaveAttribute("href", "/report");
    view.unmount();

    wrap(<RailStats streak={5} due={4} examDate="2027-01-29" examTo="/exam-prep" />);
    expect(screen.getByRole("link", { name: /days to the TCF exam/ })).toHaveAttribute("href", "/exam-prep");
  });
});

describe("Interactive PlanPanel and MobilePlanBar", () => {
  it("each plan row links to its section anchor and scrolls + focuses it on click", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    wrap(
      <div>
        <PlanPanel article={ARTICLE} answered={0} total={3} practice={[open("w1", "write"), open("s1", "speak")]} />
        <section tabIndex={-1} data-testid="practice-sec">
          <h2><span id="today-practice">Practice</span></h2>
        </section>
      </div>,
    );
    const section = screen.getByTestId("practice-sec");
    section.scrollIntoView = scrollIntoView;

    const links = within(screen.getByRole("region", { name: "Today's plan" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "#today-read",
      "#today-practice",
      "#today-write-w1",
      "#today-speak-s1",
    ]);

    await user.click(links[1]);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(section).toHaveFocus();
  });

  it("MobilePlanBar shows the active step, jump link, and done state", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    const view = wrap(
      <div>
        <MobilePlanBar article={ARTICLE} answered={1} total={3} />
        <section tabIndex={-1} data-testid="practice-sec">
          <h2><span id="today-practice">Practice</span></h2>
        </section>
      </div>,
    );
    const section = screen.getByTestId("practice-sec");
    section.scrollIntoView = scrollIntoView;
    const bar = screen.getByRole("region", { name: "Current step" });
    expect(bar).toHaveClass("lg:hidden");
    expect(within(bar).getByText("Quick questions")).toBeInTheDocument();
    expect(within(bar).getByText("1 of 3")).toBeInTheDocument();
    const jump = within(bar).getByRole("link", { name: "Jump" });
    expect(jump).toHaveAttribute("href", "#today-practice");
    await user.click(jump);
    expect(scrollIntoView).toHaveBeenCalled();
    view.unmount();

    wrap(<MobilePlanBar article={ARTICLE} answered={3} total={3} done />);
    const doneBar = screen.getByRole("region", { name: "Current step" });
    expect(within(doneBar).getByText("Session done")).toBeInTheDocument();
    expect(within(doneBar).queryByRole("link", { name: "Jump" })).not.toBeInTheDocument();
  });
});

describe("Interactive FocusPanel", () => {
  it("opens inline details with reason, mastery and contextual links, and closes on toggle or Escape", async () => {
    const user = userEvent.setup();
    const targets = [
      {
        key: "g.subj",
        label_fr: "le subjonctif présent",
        label_en: "present subjunctive",
        kind: "grammar",
        grammar_slug: "subjonctif-present",
        attempts: 6,
        strength: 0.42,
        reason: "came_back",
      },
      {
        key: "w.emprunter",
        label_fr: "emprunter",
        label_en: "to borrow",
        kind: "word",
        grammar_slug: null,
        attempts: 0,
        strength: null,
        reason: "new_word",
      },
    ];
    wrap(<FocusPanel targets={targets} returningMistakes={1} />);
    const subjBtn = screen.getByRole("button", { name: "le subjonctif présent" });
    expect(subjBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(subjBtn);
    expect(subjBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("present subjunctive")).toBeInTheDocument();
    expect(screen.getByText("Returned from recent mistakes")).toBeInTheDocument();
    expect(screen.getByText("Mastery: 42%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open grammar guide" })).toHaveAttribute(
      "href",
      "/grammar/topics/subjonctif-present",
    );
    expect(screen.queryByRole("link", { name: "Look up word" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask the assistant" }).getAttribute("href")).toMatch(
      /^\/assistant\?prompt=/,
    );

    // Switch to word target: dictionary link appears, grammar guide disappears.
    await user.click(screen.getByRole("button", { name: "emprunter" }));
    expect(screen.getByText("to borrow")).toBeInTheDocument();
    expect(screen.getByText("New word at your level")).toBeInTheDocument();
    expect(screen.queryByText(/Mastery:/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Look up word" })).toHaveAttribute(
      "href",
      "/dictionary?word=emprunter",
    );

    // Escape closes the expanded card.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "emprunter" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Look up word" })).not.toBeInTheDocument();
  });

  it("Escape from a link in the card closes it and gives focus back to the chip that opened it", async () => {
    const user = userEvent.setup();
    wrap(
      <FocusPanel
        targets={[{ key: "w.emprunter", label_fr: "emprunter", label_en: "to borrow", kind: "word", reason: "new_word" }]}
      />,
    );
    const chip = screen.getByRole("button", { name: "emprunter" });
    await user.click(chip);
    const lookUp = screen.getByRole("link", { name: "Look up word" });
    lookUp.focus();
    expect(lookUp).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("link", { name: "Look up word" })).not.toBeInTheDocument();
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(chip).toHaveFocus();
  });

  it("closes the card, and tells the rail, when its target is no longer in the session", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const subj = { key: "g.subj", label_fr: "le subjonctif", label_en: "", kind: "grammar", reason: "due" };
    const word = { key: "w.emprunter", label_fr: "emprunter", label_en: "to borrow", kind: "word", reason: "new_word" };
    const view = wrap(<FocusPanel targets={[subj, word]} onOpenChange={onOpenChange} />);
    await user.click(screen.getByRole("button", { name: "emprunter" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    view.rerender(
      <MemoryRouter>
        <FocusPanel targets={[subj]} onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole("link", { name: "Look up word" })).not.toBeInTheDocument();

    // The target coming back does not reopen a card nobody asked for.
    view.rerender(
      <MemoryRouter>
        <FocusPanel targets={[subj, word]} onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "emprunter" })).toHaveAttribute("aria-expanded", "false");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("puts the reason and the mastery on two lines with no separator", async () => {
    const user = userEvent.setup();
    wrap(
      <FocusPanel
        targets={[
          { key: "g.subj", label_fr: "le subjonctif", label_en: "", kind: "grammar", strength: 0.42, reason: "came_back" },
        ]}
      />,
    );
    await user.click(screen.getByRole("button", { name: "le subjonctif" }));
    const reason = screen.getByText("Returned from recent mistakes");
    const mastery = screen.getByText("Mastery: 42%");
    for (const line of [reason, mastery]) expect(line.tagName).toBe("P");
    expect(reason.nextElementSibling).toBe(mastery);
    expect(reason.parentElement.textContent).not.toMatch(/[\u00b7\u2022]/);
  });
});

