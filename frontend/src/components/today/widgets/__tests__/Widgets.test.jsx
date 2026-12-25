import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";

vi.mock("../../../../api/core", () => ({ startReview: vi.fn() }));
vi.mock("../../../../api/progress", () => ({ saveWordToFlashcards: vi.fn() }));
vi.mock("../../../AudioPlayButton", () => ({ default: ({ text }) => <button type="button">Audio {text}</button> }));

import { DailyGoalWidget } from "../DailyGoalWidget";
import { DailyPickWidget } from "../DailyPickWidget";
import { RhythmWidget } from "../RhythmWidget";
import { WidgetBoard } from "../WidgetBoard";
import { startReview } from "../../../../api/core";
import { saveWordToFlashcards } from "../../../../api/progress";

function Where() {
  const location = useLocation();
  return <p>at {location.pathname + location.search}</p>;
}

function wrap(ui) {
  return render(
    <MemoryRouter initialEntries={["/today"]}>
      <Routes>
        <Route path="/today" element={ui} />
        <Route path="/today/review" element={<Where />} />
        <Route path="/progress" element={<Where />} />
        <Route path="/practice/srs" element={<Where />} />
        <Route path="/assistant" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

const SAMPLE_HOME = {
  date: "2026-12-22",
  daily_goal: {
    goal_minutes: 15,
    estimated_minutes: 8,
    activities_today: 5,
    goal_reached: false,
  },
  rhythm: {
    streak: 5,
    longest_streak: 12,
    srs_due: 12,
    core_review: { due: 6, next_due_at: null, has_practised: true, open_review_id: null },
    week_xp: 145,
    week_days: [
      { date: "2026-12-16", active: true, xp: 30 },
      { date: "2026-12-17", active: false, xp: 0 },
      { date: "2026-12-18", active: true, xp: 25 },
      { date: "2026-12-19", active: true, xp: 20 },
      { date: "2026-12-20", active: true, xp: 40 },
      { date: "2026-12-21", active: true, xp: 15 },
      { date: "2026-12-22", active: true, xp: 15 },
    ],
  },
  daily_pick: {
    kind: "word",
    point_key: "word:emprunter",
    vocab_id: 142,
    headword: "emprunter",
    meaning: "to borrow",
    pronunciation: "ɑ̃.pʁœ̃.te",
    example: "J'emprunte deux livres.",
    source: "lesson",
    source_id: 12,
    reason: "new_word",
    saved_to_srs: false,
  },
};

// The real ff-actuellement entry of data/traps_fr.json, as GET /api/core/home/ passes it through.
const TRAP_PICK = {
  kind: "trap",
  point_key: "trap:ff-actuellement",
  headword: "actuellement",
  meaning: "actuellement means currently",
  title: "actuellement means currently",
  explanation:
    "Actuellement means currently or at the moment: Actuellement, je travaille à Lyon. To say actually, in the sense of in fact, use en fait.",
  pairs: [
    { wrong: "actuellement", right: "en fait", lang: "fr" },
    { wrong: "actually", right: "currently", lang: "en" },
  ],
  reason: "new_trap",
};

// A live region must stay in the accessibility tree while empty, so a
// message is announced when it arrives: never display:none (Tailwind's
// hidden or empty:hidden).
function expectMountedLiveRegion(region) {
  expect(region).toBeInTheDocument();
  expect(region.className).not.toMatch(/(^|\s)(empty:)?hidden(\s|$)/);
  expect(region).not.toHaveAttribute("hidden");
}

beforeEach(async () => {
  startReview.mockReset();
  saveWordToFlashcards.mockReset();
  await i18n.changeLanguage("en");
});

describe("DailyGoalWidget", () => {
  it("labels minutes as approximate, shows goal and links streak, review and flashcards", async () => {
    const user = userEvent.setup();
    startReview.mockResolvedValue({ data: { id: 31 } });
    wrap(<DailyGoalWidget dailyGoal={SAMPLE_HOME.daily_goal} rhythm={SAMPLE_HOME.rhythm} />);

    const card = screen.getByRole("region", { name: "Daily goal" });
    expect(within(card).getByText("about 8 min")).toBeInTheDocument();
    expect(within(card).getByText("Goal: 15 min")).toBeInTheDocument();
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "53");
    expect(within(card).getByRole("link", { name: /days in a row/ })).toHaveAttribute("href", "/progress");
    expect(within(card).getByRole("link", { name: /flashcards due/ })).toHaveAttribute("href", "/practice/srs");

    await user.click(within(card).getByRole("button", { name: /practice due/ }));
    expect(startReview).toHaveBeenCalledWith("due");
    expect(await screen.findByText("at /today/review?id=31")).toBeInTheDocument();
  });

  it("shows goal reached and French approximate copy with tu", async () => {
    await i18n.changeLanguage("fr");
    wrap(
      <DailyGoalWidget
        dailyGoal={{ goal_minutes: 15, estimated_minutes: 16, activities_today: 7, goal_reached: true }}
        rhythm={SAMPLE_HOME.rhythm}
      />,
    );
    expect(screen.getByText("environ 16 min")).toBeInTheDocument();
    expect(screen.getByText("Objectif atteint aujourd'hui")).toBeInTheDocument();
  });

  it("continues an open review without starting a new one", async () => {
    const user = userEvent.setup();
    wrap(
      <DailyGoalWidget
        dailyGoal={SAMPLE_HOME.daily_goal}
        rhythm={{
          ...SAMPLE_HOME.rhythm,
          core_review: { due: 4, next_due_at: null, has_practised: true, open_review_id: 9 },
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: /continue review/ }));
    expect(startReview).not.toHaveBeenCalled();
    expect(await screen.findByText("at /today/review?id=9")).toBeInTheDocument();
  });

  it("keeps the review status region mounted and empty before a 409 message fills it", async () => {
    const user = userEvent.setup();
    startReview.mockRejectedValue({ response: { status: 409 } });
    wrap(<DailyGoalWidget dailyGoal={SAMPLE_HOME.daily_goal} rhythm={SAMPLE_HOME.rhythm} />);
    const card = screen.getByRole("region", { name: "Daily goal" });
    const region = within(card).getByRole("status");
    expect(region).toBeEmptyDOMElement();
    expectMountedLiveRegion(region);

    await user.click(within(card).getByRole("button", { name: /practice due/ }));
    expect(await within(card).findByText("Nothing to review right now.")).toBe(region);
    expectMountedLiveRegion(region);
  });
});

describe("DailyPickWidget", () => {
  it("renders frozen word pick with reason on its own line and 1-tap Save to flashcards", async () => {
    const user = userEvent.setup();
    saveWordToFlashcards.mockResolvedValue({ data: { id: 1, saved: true, created: true } });
    wrap(<DailyPickWidget pick={SAMPLE_HOME.daily_pick} />);

    const card = screen.getByRole("region", { name: "Word of the day" });
    expect(within(card).getByText("emprunter")).toHaveAttribute("lang", "fr");
    expect(within(card).getByText("to borrow")).toBeInTheDocument();
    expect(within(card).getByText("New word at your level")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Ask the assistant" }).getAttribute("href")).toMatch(
      /^\/assistant\?prompt=/,
    );

    const saveBtn = within(card).getByRole("button", { name: "Save to flashcards" });
    await user.click(saveBtn);
    expect(saveWordToFlashcards).toHaveBeenCalledWith({
      word: "emprunter",
      meaning: "to borrow",
      example: "J'emprunte deux livres.",
      source: "lesson",
      sourceId: 12,
    });
    expect(await within(card).findByRole("button", { name: "Saved to flashcards" })).toBeDisabled();
  });

  it("sets the pronunciation in the normal text face, quiet, never monospace", () => {
    wrap(<DailyPickWidget pick={SAMPLE_HOME.daily_pick} />);
    const ipa = screen.getByText("/ɑ̃.pʁœ̃.te/");
    expect(ipa.className).not.toMatch(/font-mono/);
    expect(ipa).toHaveClass("text-caption", "text-fg-2");
  });

  it("keeps the save status region mounted and empty before a save error fills it", async () => {
    const user = userEvent.setup();
    saveWordToFlashcards.mockRejectedValue(new Error("down"));
    wrap(<DailyPickWidget pick={SAMPLE_HOME.daily_pick} />);
    const card = screen.getByRole("region", { name: "Word of the day" });
    const region = within(card).getByRole("status");
    expect(region).toBeEmptyDOMElement();
    expectMountedLiveRegion(region);

    await user.click(within(card).getByRole("button", { name: "Save to flashcards" }));
    expect(await within(card).findByText("Could not save right now.")).toBe(region);
    expectMountedLiveRegion(region);
  });

  it("renders nothing for a null pick (today's session not built yet)", () => {
    const { container } = wrap(<DailyPickWidget pick={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the trap's real pairs, wrong and right, each in the pair's language", async () => {
    const user = userEvent.setup();
    wrap(<DailyPickWidget pick={TRAP_PICK} />);
    const card = screen.getByRole("region", { name: "Trap of the day" });
    await user.click(within(card).getByRole("button", { name: "Compare pair" }));

    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Wrong:\s*actuellement\s*Right:\s*en fait/);
    expect(rows[1]).toHaveTextContent(/Wrong:\s*actually\s*Right:\s*currently/);
    for (const [row, pair] of rows.map((r, i) => [r, TRAP_PICK.pairs[i]])) {
      expect(within(row).getByText(pair.wrong)).toHaveAttribute("lang", pair.lang);
      expect(within(row).getByText(pair.right)).toHaveAttribute("lang", pair.lang);
    }
    // The English pair is never marked as French.
    expect(within(card).getByText("actually")).not.toHaveAttribute("lang", "fr");
  });

  it("renders trap pick, expands comparison tip, and restores focus to toggle on Escape", async () => {
    const user = userEvent.setup();
    wrap(<DailyPickWidget pick={TRAP_PICK} />);

    const card = screen.getByRole("region", { name: "Trap of the day" });
    expect(within(card).getByText("New trap to watch for")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Save to flashcards" })).not.toBeInTheDocument();

    const toggle = within(card).getByRole("button", { name: "Compare pair" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(card).getByText(TRAP_PICK.explanation)).toBeInTheDocument();
    expect(within(card).getByText("en fait")).toHaveAttribute("lang", "fr");

    // Move focus inside the card then press Escape: tip closes and focus returns to toggle.
    within(card).getByRole("link", { name: "Ask the assistant" }).focus();
    await user.keyboard("{Escape}");
    expect(within(card).queryByText(TRAP_PICK.explanation)).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });
});

describe("DailyGoalWidget without a streak", () => {
  it("leaves the streak out at 0", () => {
    wrap(<DailyGoalWidget dailyGoal={SAMPLE_HOME.daily_goal} rhythm={{ ...SAMPLE_HOME.rhythm, streak: 0 }} />);
    const card = screen.getByRole("region", { name: "Daily goal" });
    expect(within(card).queryByText(/in a row/)).not.toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /flashcards due/ })).toBeInTheDocument();
  });
});

describe("RhythmWidget", () => {
  it("says that the learner practised on an active day without XP", async () => {
    const rhythm = {
      ...SAMPLE_HOME.rhythm,
      week_days: [
        { date: "2026-12-16", active: true, xp: 30 },
        { date: "2026-12-17", active: true, xp: 0 },
        { date: "2026-12-18", active: false, xp: 0 },
      ],
    };
    const labels = () => screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
    const view = wrap(<RhythmWidget rhythm={rhythm} />);
    expect(labels()).toEqual([
      expect.stringMatching(/^Wednesday.*: 30 XP$/),
      expect.stringMatching(/^Thursday.*: you practised$/),
      expect.stringMatching(/^Friday.*: 0 XP$/),
    ]);
    view.unmount();

    await i18n.changeLanguage("fr");
    wrap(<RhythmWidget rhythm={rhythm} />);
    expect(labels()[1]).toMatch(/^jeudi.* : tu as pratiqué$/);
  });

  it("shows 7 days with short weekday labels, active count, weekly XP and Progress link", () => {
    wrap(<RhythmWidget rhythm={SAMPLE_HOME.rhythm} />);
    const card = screen.getByRole("region", { name: "7-day rhythm" });
    expect(within(card).getByText("6 of 7 days")).toBeInTheDocument();
    expect(within(card).getByText("145 XP")).toBeInTheDocument();
    const items = within(card).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    // Short weekday labels (Wed, Thu, Fri, Sat, Sun, Mon, Tue) rather than ambiguous single letters.
    expect(items.map((li) => li.textContent)).toEqual(["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"]);
    expect(within(card).getByRole("link", { name: "View progress" })).toHaveAttribute("href", "/progress");
  });
});

describe("WidgetBoard", () => {
  it("renders the three default widgets with no internal mode caption and hides when home is null", () => {
    const empty = wrap(<WidgetBoard home={null} />);
    expect(screen.queryByRole("region", { name: "Your day at a glance" })).not.toBeInTheDocument();
    empty.unmount();

    wrap(<WidgetBoard home={SAMPLE_HOME} />);
    const board = screen.getByRole("region", { name: "Your day at a glance" });
    expect(within(board).getByRole("region", { name: "Daily goal" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "Word of the day" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "7-day rhythm" })).toBeInTheDocument();
    expect(board.textContent).not.toMatch(/General mode|Exam prep mode|Agentic mode/i);
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|\u2014|\u2013/u);
  });

  it("renders the goal and rhythm widgets calmly when daily_pick is null", () => {
    wrap(<WidgetBoard home={{ ...SAMPLE_HOME, daily_pick: null }} />);
    const board = screen.getByRole("region", { name: "Your day at a glance" });
    expect(within(board).getByRole("region", { name: "Daily goal" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "7-day rhythm" })).toBeInTheDocument();
    expect(within(board).queryByRole("region", { name: /of the day/ })).not.toBeInTheDocument();
  });
});
