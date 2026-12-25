import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../../i18n";
import { HISTORIES, HISTORY_DAY, withExam } from "../../../../kit/fixtures/histories";
import { forgetShown } from "../../../../lib/lastShown";
import { Compass } from "../Compass";
import { Days } from "../Days";
import { Path } from "../Path";

const show = (node) => render(<MemoryRouter>{node}</MemoryRouter>);
const { none, threeDays, fiveMonths, quietYear } = HISTORIES;
const GOAL = { level: "B2", nclc: null, date: null, date_passed: false, reached: false };
const stops = () => screen.getAllByRole("listitem").map((li) => li.textContent);
const narrow = async (test) => {
  // Without ResizeObserver the layout takes the fallback width; here a phone's.
  vi.stubGlobal("ResizeObserver", class {
    constructor(onSize) {
      this.onSize = onSize;
    }
    observe() {
      this.onSize([{ contentRect: { width: 288 } }]);
    }
    disconnect() {}
  });
  try {
    await test();
  } finally {
    vi.unstubAllGlobals();
  }
};

beforeEach(async () => {
  forgetShown();
  await i18n.changeLanguage("en");
});

describe("Path", () => {
  const path = (over = {}, props = {}) => show(<Path path={{ ...fiveMonths.path, ...over }} today={HISTORY_DAY} {...props} />);

  it("reads as a list in the order of time, and says how much of it was practised", () => {
    path();
    expect(screen.getByRole("region", { name: "Your path" })).toBeInTheDocument();
    const said = stops();
    expect(said[0]).toMatch(/^The level you gave: A2.*Your start/);
    expect(said.at(-2)).toContain("You, today");
    expect(said.at(-1)).toContain("Your TCF, 14 March");
    expect(said.at(-1)).toContain("NCLC 7");
    expect(screen.getByText(/^You practised in \d+ of the \d+ weeks since/)).toHaveClass("sr-only");
    expect(document.querySelector("svg.path-drawing")).toHaveAttribute("aria-hidden", "true");
  });

  it("fills only the levels the exam tests confirmed: the given level and the goal are open", () => {
    path();
    const filled = [...document.querySelectorAll(".path-level-filled")].map((el) => el.textContent);
    const open = [...document.querySelectorAll(".path-level-open")].map((el) => el.textContent);
    expect(filled).toEqual(["B1"]);
    expect(open).toEqual(["A2", "B2"]);
  });

  it("under today stands the report's word, or the day, or the weeks with practice; never a percent", () => {
    path();
    expect(screen.getByText("Reading already shows B2, to confirm")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("%");
  });

  it("three days in: the day it is, and a link to add an exam date", () => {
    show(<Path path={threeDays.path} today={HISTORY_DAY} />);
    expect(screen.getByText("Day 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add an exam date" })).toHaveAttribute("href", "/settings/profile");
  });

  it("a year with little practice: four weeks with practice, not a number of days", () => {
    show(<Path path={quietYear.path} today={HISTORY_DAY} />);
    expect(screen.getByText("4 weeks with practice")).toBeInTheDocument();
    expect(document.querySelectorAll(".path-solid").length).toBeGreaterThan(0);
  });

  it("before the first practice: today, the goal and what draws the line", () => {
    show(<Path path={none.path} goal={GOAL} today={HISTORY_DAY} />);
    expect(stops()).toHaveLength(2);
    expect(screen.getByText("The line starts with your first session")).toBeInTheDocument();
    expect(document.querySelector(".path-solid")).toBeNull();
    expect(document.querySelector(".path-rest")).toBeNull();
  });

  it("an exam that has passed asks for the next date; a goal that is reached, for a new goal", () => {
    const passed = withExam(fiveMonths, "2026-12-10", { date_passed: true }).path;
    const { unmount } = show(<Path path={passed} today={HISTORY_DAY} />);
    expect(screen.getByRole("link", { name: "Add your next exam date" })).toBeInTheDocument();
    unmount();
    path({ goal: { ...fiveMonths.path.goal, reached: true } });
    expect(screen.getByText("Goal reached")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Choose a new goal" })).toBeInTheDocument();
    expect(document.querySelectorAll(".path-level-filled")).toHaveLength(2);
  });

  it("a phone draws the levels only, and still reads out every moment", () =>
    narrow(async () => {
      path();
      const count = 3 + fiveMonths.path.moments.length;
      expect(stops()).toHaveLength(count);
      expect(screen.getAllByRole("listitem").some((li) => li.className === "sr-only")).toBe(true);
      expect(screen.getByRole("link", { name: "Change your goal" })).toBeInTheDocument();
      expect(screen.getByText("Reading already shows B2, to confirm")).toBeInTheDocument();
    }));

  it("speaks French", async () => {
    await i18n.changeLanguage("fr");
    path();
    expect(screen.getByText("Toi, aujourd'hui")).toBeInTheDocument();
    expect(screen.getByText("Ton TCF, le 14 mars")).toBeInTheDocument();
  });
});

describe("Compass", () => {
  it("each skill is a link that says its value and on how many answers it rests", () => {
    show(<Compass skills={fiveMonths.compass} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(5);
    expect(screen.getByRole("link", { name: /Listening.*60%.*40 answers/ })).toHaveAttribute("href", "/practice/dictation");
    expect(screen.getByRole("link", { name: /Speaking.*2 of 3 so far/ })).toHaveAttribute("href", "/exam-prep/EO");
    expect(screen.getByText("Right answers in practice, last 30 days")).toBeInTheDocument();
    expect(document.querySelector(".compass-shape")).not.toBeNull();
  });

  it("with fewer than three known skills it draws rays, not a shape", () => {
    show(<Compass skills={threeDays.compass} />);
    expect(document.querySelector(".compass-shape")).toBeNull();
    expect(document.querySelectorAll(".compass-ray")).toHaveLength(1);
  });

  it("before the first practice everything is to discover, and no number is shown", () => {
    show(<Compass skills={none.compass} />);
    expect(screen.getAllByText("to discover")).toHaveLength(5);
    expect(document.body.textContent).not.toMatch(/\d/);
  });
});

describe("Days", () => {
  const squares = () => screen.getAllByRole("button");

  it("draws one square for each day, today marked and said, and no square before the first day", () => {
    show(<Days days={threeDays.days} today={HISTORY_DAY} />);
    expect(squares()).toHaveLength(3);
    const today = squares().at(-1);
    expect(today).toHaveAttribute("aria-current", "date");
    expect(today).toHaveAccessibleName(/24 December.*\(today\): \d+ activit/);
  });

  it("is one stop of the tab key, and the arrows move between the days", async () => {
    show(<Days days={fiveMonths.days} today={HISTORY_DAY} />);
    await userEvent.tab();
    const today = squares().at(-1);
    expect(today).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(squares().at(-2)).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(squares().at(-9)).toHaveFocus();
    // Its day is written out for everyone, not only read aloud.
    expect(screen.getByText(squares().at(-9).getAttribute("aria-label"))).toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{ArrowDown}");
    expect(today).toHaveFocus();
    await userEvent.tab();
    expect(squares().every((s) => s !== document.activeElement)).toBe(true);
  });

  it("says the day that is pointed at, then what the colours mean again", () => {
    show(<Days days={fiveMonths.days} today={HISTORY_DAY} />);
    const square = squares()[0];
    expect(screen.getByText(/^Less/)).toBeInTheDocument();
    fireEvent.pointerEnter(square);
    expect(screen.getByText(square.getAttribute("aria-label"))).toBeInTheDocument();
    fireEvent.pointerLeave(screen.getByRole("group"));
    expect(screen.getByText(/^Less/)).toBeInTheDocument();
  });

  it("shows the run and the best; a run that has ended shows only the best, never a zero", () => {
    const { unmount } = show(<Days days={fiveMonths.days} today={HISTORY_DAY} />);
    expect(screen.getByText("days in a row")).toBeInTheDocument();
    expect(screen.getByText("at best")).toBeInTheDocument();
    unmount();
    show(<Days days={{ ...fiveMonths.days, current: 0 }} today={HISTORY_DAY} />);
    expect(screen.queryByText("days in a row")).not.toBeInTheDocument();
    expect(screen.getByText("days in a row at best")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("before the first practice the only square is today's", () => {
    show(<Days days={null} today={HISTORY_DAY} />);
    expect(squares()).toHaveLength(1);
    expect(within(screen.getByRole("region", { name: "Your days" })).getByText("The first square is for today")).toBeInTheDocument();
  });
});
