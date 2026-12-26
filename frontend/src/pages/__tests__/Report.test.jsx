import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const authValue = { user: { username: "ada", target_language: "fr", tcf_target_nclc: 7 } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../api/core", () => ({ getReport: vi.fn() }));

import Report from "../Report";
import { getReport } from "../../api/core";

const week = (start, rate, answers = 12) => ({ start, rate, answers });
const STARTS = [
  "2026-10-12",
  "2026-10-19",
  "2026-10-26",
  "2026-11-02",
  "2026-11-09",
  "2026-11-16",
  "2026-11-23",
  "2026-11-30",
];

const section = (skill, exam, daily, status) => ({ skill, exam, daily, status });

// The sample of the spec's mockup B.
const report = (over = {}) => ({
  target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
  exam_date: "2027-04-15",
  weeks_left: { weeks: 19, passed: false },
  overall: { status: "behind", sections: ["writing"] },
  sections: [
    section(
      "listening",
      { band: "B2", below: false, confirmed: true, tests: 4, full: 0 },
      { band: "B2", answers: 212, practised: true },
      "at_target",
    ),
    section(
      "reading",
      { band: "B2", below: false, confirmed: true, tests: 5, full: 0 },
      { band: null, answers: 9, practised: true },
      "at_target",
    ),
    section(
      "writing",
      { band: "B1", below: false, confirmed: true, tests: 3, full: 1 },
      { band: null, answers: 0, practised: false },
      "below_target",
    ),
    section(
      "speaking",
      { band: null, below: false, confirmed: false, tests: 1, full: 0 },
      { band: null, answers: 0, practised: false },
      "not_enough",
    ),
  ],
  came_back: {
    weeks: STARTS.map((s, i) => week(s, [0.31, 0.3, null, 0.25, 0.2, 0.18, 0.15, 0.12][i])),
    enough: true,
  },
  points: {
    strongest: [{ key: "g:pc-etre", label: "le passé composé avec être" }],
    weakest: [{ key: "g:subj", label: "le subjonctif présent" }],
    enough: true,
  },
  ...over,
});

// Task 4's report for a learner with no data at all.
const empty = () => ({
  target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
  exam_date: null,
  weeks_left: null,
  overall: { status: "not_enough", sections: ["listening", "reading", "writing", "speaking"] },
  sections: ["listening", "reading", "writing", "speaking"].map((skill) =>
    section(
      skill,
      { band: null, below: false, confirmed: false, tests: 0, full: 0 },
      { band: null, answers: 0, practised: skill === "listening" || skill === "reading" },
      "not_enough",
    ),
  ),
  came_back: { weeks: STARTS.map((s) => week(s, null, 0)), enough: false },
  points: { strongest: [], weakest: [], enough: false },
});

function renderReport() {
  return render(
    <MemoryRouter initialEntries={["/report"]}>
      <Routes>
        <Route path="/report" element={<Report />} />
        <Route path="/settings/profile" element={<p>settings page</p>} />
        <Route path="/today" element={<p>today page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const tile = (name) => screen.getByRole("listitem", { name });

beforeEach(async () => {
  getReport.mockReset();
  getReport.mockResolvedValue({ data: report() });
  authValue.user.target_language = "fr";
  await i18n.changeLanguage("en");
});

describe("Report", () => {
  it("renders four tiles with bands and statuses", async () => {
    renderReport();
    expect(await screen.findByRole("heading", { level: 1, name: "Ton rapport TCF" })).toBeInTheDocument();
    // French on purpose, also in an English interface.
    expect(screen.getByText("Ton rapport TCF")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("target NCLC 7 (B2), exam in 19 weeks")).toBeInTheDocument();
    expect(screen.getByText("Behind on writing.")).toBeInTheDocument();

    const listening = tile("Listening");
    expect(within(listening).getByText("B2")).toBeInTheDocument();
    expect(within(listening).getByText("about NCLC 7 to 8")).toBeInTheDocument();
    expect(within(listening).getByText("Based on 4 tests")).toBeInTheDocument();
    expect(within(listening).getByText("Daily work: about B2")).toBeInTheDocument();
    expect(within(listening).getByText("At target")).toHaveClass("text-ok");

    const reading = tile("Reading");
    expect(within(reading).getByText("Based on 5 tests")).toBeInTheDocument();
    expect(within(reading).getByText("Daily work: not enough answers yet")).toBeInTheDocument();

    const writing = tile("Writing");
    expect(within(writing).getByText("B1")).toBeInTheDocument();
    expect(within(writing).getByText("about NCLC 5 to 6")).toBeInTheDocument();
    expect(within(writing).getByText("Based on 3 tests, 1 of them full")).toBeInTheDocument();
    expect(within(writing).getByText("Daily work: not practised yet")).toBeInTheDocument();
    expect(within(writing).getByText("Below target")).toHaveClass("text-warn");

    const speaking = tile("Speaking");
    expect(within(speaking).getByText("?")).toBeInTheDocument();
    expect(within(speaking).getByText("1 test, not enough yet to estimate your level")).toBeInTheDocument();
    expect(within(speaking).getByText("Not enough exam practice yet")).toHaveClass("text-fg-3");

    expect(screen.getByText("le passé composé avec être")).toBeInTheDocument();
    expect(screen.getByText("le subjonctif présent")).toBeInTheDocument();
  });

  it("renders all empty states", async () => {
    getReport.mockResolvedValue({ data: empty() });
    renderReport();
    await screen.findByRole("heading", { level: 1, name: "Ton rapport TCF" });
    expect(screen.getByText("target NCLC 7 (B2)")).toBeInTheDocument();
    expect(
      screen.getByText("Not enough exam practice yet in listening, reading, writing, and speaking."),
    ).toBeInTheDocument();
    for (const name of ["Listening", "Reading", "Writing", "Speaking"]) {
      const card = tile(name);
      expect(within(card).getByText("?")).toBeInTheDocument();
      expect(within(card).getByText("0 tests, not enough yet to estimate your level")).toBeInTheDocument();
      expect(within(card).getByText("Not enough exam practice yet")).toBeInTheDocument();
    }
    expect(within(tile("Listening")).getByText("Daily work: not enough answers yet")).toBeInTheDocument();
    expect(within(tile("Speaking")).getByText("Daily work: not practised yet")).toBeInTheDocument();
    expect(screen.getByText("Not enough answers yet to see a trend.")).toBeInTheDocument();
    expect(screen.getByText("Not enough answers yet.")).toBeInTheDocument();
    expect(screen.queryByText(/needs the top of/)).not.toBeInTheDocument();
  });

  it("shows below and question mark bands", async () => {
    const data = report();
    data.sections[0] = section(
      "listening",
      { band: "B1", below: true, confirmed: false, tests: 6, full: 0 },
      { band: "A1", answers: 40, practised: true },
      "below_target",
    );
    data.sections[3] = section(
      "speaking",
      { band: null, below: false, confirmed: false, tests: 2, full: 0 },
      { band: null, answers: 0, practised: false },
      "not_enough",
    );
    data.overall = { status: "behind", sections: ["listening", "writing"] };
    getReport.mockResolvedValue({ data });
    renderReport();
    const listening = await screen.findByRole("listitem", { name: "Listening" });
    expect(within(listening).getByText("below B1")).toBeInTheDocument();
    expect(within(listening).getByText("Based on 6 tests")).toBeInTheDocument();
    expect(within(listening).getByText("Daily work: about A1")).toBeInTheDocument();
    expect(within(tile("Speaking")).getByText("?")).toBeInTheDocument();
    expect(within(tile("Speaking")).getByText("2 tests, not enough yet to estimate your level")).toBeInTheDocument();
    expect(screen.getByText("Behind on listening and writing.")).toBeInTheDocument();
  });

  it("upper of band line only when flagged", async () => {
    getReport.mockResolvedValue({
      data: report({ target: { nclc: 8, band: "B2", upper_of_band: true, next_band: "C1" } }),
    });
    renderReport();
    expect(
      await screen.findByText("NCLC 8 needs the top of B2; exam practice at C1 level will tell you more."),
    ).toBeInTheDocument();
  });

  it("does not show the upper of band line when not flagged", async () => {
    renderReport();
    await screen.findByRole("heading", { level: 1, name: "Ton rapport TCF" });
    expect(screen.queryByText(/needs the top of/)).not.toBeInTheDocument();
  });

  it("exam passed links settings", async () => {
    getReport.mockResolvedValue({
      data: report({ exam_date: "2026-11-01", weeks_left: { weeks: 0, passed: true } }),
    });
    renderReport();
    expect(await screen.findByText(/target NCLC 7 \(B2\), exam date passed\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change it in Settings." })).toHaveAttribute("href", "/settings/profile");
    expect(screen.queryByText(/exam in/)).not.toBeInTheDocument();
  });

  it("says this week when the exam is under 7 days away", async () => {
    getReport.mockResolvedValue({
      data: report({ exam_date: "2026-12-06", weeks_left: { weeks: 0, passed: false } }),
    });
    renderReport();
    expect(await screen.findByText("target NCLC 7 (B2), exam this week")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Change it in Settings." })).not.toBeInTheDocument();
  });

  it("came back caption up and down", async () => {
    const { unmount } = renderReport();
    expect(await screen.findByText("This week 12%, down from 31%.")).toBeInTheDocument();
    // Eight bars, the uncounted week an empty one, and a text summary for screen readers.
    expect(screen.getAllByTestId("came-back-bar")).toHaveLength(8);
    expect(screen.getAllByTestId("came-back-bar").filter((b) => b.dataset.counted === "false")).toHaveLength(1);
    const summary = screen.getByRole("list", { name: "Mistakes that came back, by week" });
    expect(within(summary).getAllByRole("listitem")).toHaveLength(8);
    expect(within(summary).getByText(/Oct 26: not enough answers/)).toBeInTheDocument();
    unmount();

    const rates = [null, 0.1, 0.2, null, null, null, 0.4, null];
    getReport.mockResolvedValue({
      data: report({ came_back: { weeks: STARTS.map((s, i) => week(s, rates[i])), enough: true } }),
    });
    renderReport();
    expect(await screen.findByText("Latest week 40%, up from 10%.")).toBeInTheDocument();
  });

  it.each([
    ["a 500 response", { response: { status: 500 } }],
    ["a network error", new Error("net")],
  ])("shows the error alert and Retry after %s", async (_name, error) => {
    getReport.mockRejectedValueOnce(error);
    renderReport();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    getReport.mockResolvedValue({ data: report() });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ton rapport TCF" })).toBeInTheDocument();
  });

  it("draws low rates low", async () => {
    const rates = [0.03, 0.02, null, null, null, null, null, null];
    getReport.mockResolvedValue({
      data: report({ came_back: { weeks: STARTS.map((s, i) => week(s, rates[i])), enough: true } }),
    });
    renderReport();
    const bars = await screen.findAllByTestId("came-back-bar");
    const fill = bars[0].firstElementChild;
    expect(parseFloat(fill.style.height)).toBeLessThan(10);
  });

  it("says not enough data in the quiet tone", async () => {
    getReport.mockResolvedValue({ data: empty() });
    renderReport();
    const line = await screen.findByText(/^Not enough exam practice yet in/);
    expect(line.className).toContain("text-fg-3");
  });

  it("no target shows the settings line", async () => {
    getReport.mockRejectedValue({ response: { status: 404, data: { code: "no_target" } } });
    renderReport();
    const link = await screen.findByRole("link", { name: "Choose a TCF target in Settings" });
    expect(link).toHaveAttribute("href", "/settings/profile");
    expect(screen.queryByRole("listitem", { name: "Listening" })).not.toBeInTheDocument();
  });

  it("renders in French", async () => {
    await i18n.changeLanguage("fr");
    renderReport();
    expect(await screen.findByText("objectif NCLC 7 (B2), examen dans 19 semaines")).toBeInTheDocument();
    expect(screen.getByText("Cette semaine 12 %, en baisse par rapport à 31 %.")).toBeInTheDocument();
  });

  it("declares the sky at its route", () => {
    expect(shellRoute("report")).toEqual({ element: "<Surface sky><Report /></Surface>", inGroup: false });
  });

  it("the four section tiles share a height", async () => {
    renderReport();
    const listening = await screen.findByRole("listitem", { name: "Listening" });
    const list = listening.closest("ul");
    // Side by side (from sm) the tiles share a height; stacked on a phone each keeps its own.
    expect(list).toHaveClass("sm:auto-rows-fr", "sm:grid-cols-2");
    expect(list).not.toHaveClass("auto-rows-fr");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    for (const item of items) expect(item).toHaveClass("h-full", "glass");
  });

  it("while loading: the title and one status line", async () => {
    getReport.mockReturnValue(new Promise(() => {}));
    renderReport();
    expect(screen.getByRole("heading", { level: 1, name: "Ton rapport TCF" })).toBeInTheDocument();
    const status = screen.getAllByRole("status");
    expect(status).toHaveLength(1);
    expect(status[0]).toHaveTextContent("Loading your report…");
  });

  it("sends an English learner to Today", async () => {
    authValue.user.target_language = "en";
    renderReport();
    expect(await screen.findByText("today page")).toBeInTheDocument();
    expect(getReport).not.toHaveBeenCalled();
  });
});
