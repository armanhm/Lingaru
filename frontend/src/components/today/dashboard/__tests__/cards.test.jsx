import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";

vi.mock("../../../../api/core", () => ({ startReview: vi.fn() }));
import { startReview } from "../../../../api/core";
import { homeData, session } from "../../../../test/todayData";
import { forgetShown } from "../../../../lib/lastShown";
import { FlashcardsCard } from "../FlashcardsCard";
import { hasFlashcards } from "../../../../lib/todaySummary";
import { SessionCard } from "../SessionCard";
import { TcfCard } from "../TcfCard";

const Review = () => <p>{`review ${useLocation().search}`}</p>;
const show = (node) =>
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={node} />
        <Route path="/today/review" element={<Review />} />
      </Routes>
    </MemoryRouter>,
  );

const right = { given: "le", correct: true, expected: "le", explanation: "" };
const answered = (n) => session().items.map((item, i) => (i < n ? { ...item, answer: { ...right, correct: i > 0 } } : item));
const write = (status) => ({ id: "w1", kind: "write", prompt: "Écris.", answer: status ? { id: 1, status, given: "Oui." } : null });

beforeEach(async () => {
  forgetShown();
  startReview.mockReset();
  await i18n.changeLanguage("en");
});

// The flashcards of the day, as GET /core/home/ counts them.
const plan = (reviews, fresh = 0, done = 0) => ({ reviews, new: fresh, done, finished: reviews + fresh === 0 });

describe("SessionCard", () => {
  const card = (over = {}, home = homeData(), props = {}) =>
    show(<SessionCard session={over && session(over)} home={home} onRetry={() => {}} {...props} />);

  it("says what it holds, with the way in and how long it takes", () => {
    card({ practice: [write()] });
    expect(screen.getByText("3 questions and a text")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Start, about \d+ min$/ })).toHaveAttribute("href", "/today/session");
    expect(screen.getByRole("link", { name: "Something else" })).toHaveAttribute("href", "/practice");
    const steps = within(screen.getByRole("list", { name: "What it holds" })).getAllByRole("listitem");
    expect(steps.map((li) => li.textContent)).toEqual(["Quick questions0 of 3", "Write a few lines5 min"]);
  });

  it("names the points it is built around, two at most", () => {
    const point = (n) => ({ key: `grammar.p${n}`, label_fr: `le point ${n}`, label_en: `point ${n}`, kind: "grammar" });
    card({ targets: [point(1), point(2), point(3)] });
    expect(screen.getByText("Around le point 1 and le point 2")).toBeInTheDocument();
  });

  it("started, the button goes on; the ring says the minutes as an estimate", () => {
    card({ items: answered(2), practice: [write()] }, homeData({ daily_goal: { goal_minutes: 15, estimated_minutes: 4 } }));
    expect(screen.getByRole("link", { name: /^Continue, about \d+ min$/ })).toBeInTheDocument();
    expect(screen.getByText("About 4 of 15 minutes today")).toBeInTheDocument();
  });

  it("without home there is no ring, and the session is all there", () => {
    card({}, null);
    expect(screen.queryByText(/minutes today/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Start/ })).toBeInTheDocument();
  });

  const done = { items: answered(3), practice: [write("marked")] };
  it("done, it shows the result and one thing to do next: what is due first", () => {
    card(done, homeData({ rhythm: { ...homeData().rhythm, flashcards: plan(4, 2) } }));
    expect(screen.getByText("2 of 3 right")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go through 6 flashcards" })).toHaveAttribute("href", "/practice/srs");
    expect(screen.getByRole("link", { name: "See the session again" })).toHaveAttribute("href", "/today/session");
    expect(screen.queryByRole("link", { name: "Something else" })).not.toBeInTheDocument();
  });

  it("done, and the cards of the day too: the practice points, then the skill the compass knows least", async () => {
    startReview.mockResolvedValue({ data: { id: 31 } });
    const rhythm = (due) => ({ ...homeData().rhythm, flashcards: plan(0, 0, 17), core_review: { due, open_review_id: null } });
    const first = card(done, homeData({ rhythm: rhythm(4) }));
    await userEvent.click(screen.getByRole("button", { name: "Review 4 practice points" }));
    expect(startReview).toHaveBeenCalledWith("due");
    first.unmount();

    const second = card(done, homeData({ rhythm: rhythm(0) }));
    expect(screen.getByRole("link", { name: "Speak for a few minutes" })).toHaveAttribute("href", "/exam-prep/EO");
    second.unmount();

    card(done, null);
    expect(screen.getByRole("link", { name: "Practise something else" })).toHaveAttribute("href", "/practice");
  });

  it("done, a review left open comes first", () => {
    const rhythm = { flashcards: plan(6), core_review: { due: 4, open_review_id: 31 } };
    card(done, homeData({ rhythm }));
    expect(screen.getByRole("link", { name: "Continue your review" })).toHaveAttribute("href", "/today/review?id=31");
  });

  it("loads as a status and fails with Retry, on its own", async () => {
    const loading = show(<SessionCard session={null} home={homeData()} onRetry={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    loading.unmount();
    const onRetry = vi.fn();
    show(<SessionCard session={null} failed home={homeData()} onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("We could not load today's session.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("TcfCard", () => {
  const TODAY = "2026-12-01";
  const section = (skill, status, tests = 2) => ({ skill, status, exam: { tests } });
  const tcf = (...sections) => ({ kind: "tcf", sections });
  const card = (props) => show(<TcfCard today={TODAY} {...props} />);
  const mixed = tcf(
    section("listening", "at_target"),
    section("reading", "at_target"),
    section("writing", "below_target"),
    section("speaking", "not_enough", 0),
  );

  it("one sentence in the report's words, never a distance", () => {
    card({ readiness: mixed, date: "2027-03-14" });
    expect(screen.getByRole("heading", { name: "Your TCF, 14 March" })).toBeInTheDocument();
    expect(screen.getByText("Writing: below your target so far")).toBeInTheDocument();
    expect(screen.getByText("At your target: listening and reading. Not tested yet: speaking.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See your report" })).toHaveAttribute("href", "/report");
    expect(document.body.textContent).not.toMatch(/%|points|weeks/);
  });

  it.each([
    ["2026-12-01", "It is today"],
    ["2026-12-02", "It is tomorrow"],
    ["2026-12-04", "In 3 days"],
  ])("close to the exam (%s) it only encourages", (date, line) => {
    card({ readiness: mixed, date });
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByText("What you have learnt goes with you.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("below");
  });

  it("asks for a date, the next date or a target where one is missing", () => {
    const first = card({ readiness: null });
    expect(screen.getByText("Do you have an exam date?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add it to your path" })).toHaveAttribute("href", "/settings/profile");
    first.unmount();
    const second = card({ readiness: null, date: "2026-11-01", passed: true });
    expect(screen.getByText("Your exam date has passed")).toBeInTheDocument();
    second.unmount();
    card({ readiness: null, date: "2027-03-14" });
    expect(screen.getByRole("link", { name: "Set your target" })).toBeInTheDocument();
  });
});

describe("FlashcardsCard", () => {
  it("says what is left of the day and about how long it takes", () => {
    const first = show(<FlashcardsCard cards={plan(12, 5)} review={{ due: 0 }} />);
    expect(screen.getByText("12 to review, 5 new")).toBeInTheDocument();
    expect(screen.getByText("About 4 minutes")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go through the cards" })).toHaveAttribute("href", "/practice/srs");
    first.unmount();
    show(<FlashcardsCard cards={plan(0, 5, 12)} review={{ due: 0 }} />);
    expect(screen.getByText("5 new words")).toBeInTheDocument();
    expect(screen.getByText("About 1 minute")).toBeInTheDocument();
  });

  it("a full day is a number like any other", () => {
    show(<FlashcardsCard cards={plan(55, 5)} review={{ due: 0 }} />);
    expect(screen.getByText("55 to review, 5 new")).toBeInTheDocument();
    expect(screen.getByText("About 12 minutes")).toBeInTheDocument();
  });

  it("done for today, without a push to go on", () => {
    show(<FlashcardsCard cards={plan(0, 0, 17)} review={{ due: 0 }} />);
    expect(screen.getByText("Done for today")).toBeInTheDocument();
    expect(screen.getByText("You went through 17 cards today.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("with no cards today it speaks only of the practice points", () => {
    show(<FlashcardsCard cards={plan(0)} review={{ due: 6 }} />);
    expect(screen.getByRole("region", { name: "Practice points" })).toHaveTextContent("6 to review");
    expect(screen.getByRole("button", { name: "Review the points" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/card|Done|Nothing/);
  });

  it("has nothing to say on a day without cards or points", () => {
    expect(hasFlashcards({ flashcards: plan(0), core_review: { due: 0, open_review_id: null } })).toBe(false);
    expect(hasFlashcards({ flashcards: plan(0, 0, 3), core_review: { due: 0 } })).toBe(true);
    expect(hasFlashcards({ flashcards: plan(0, 5), core_review: { due: 0 } })).toBe(true);
    expect(hasFlashcards({ flashcards: plan(0), core_review: { due: 2 } })).toBe(true);
    expect(hasFlashcards({ flashcards: plan(0), core_review: { due: 0, open_review_id: 4 } })).toBe(true);
    expect(hasFlashcards(undefined)).toBe(false);
  });

  it("starts a review of the points due, and says in words when it cannot", async () => {
    startReview.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ data: { id: 31 } });
    show(<FlashcardsCard cards={plan(3)} review={{ due: 6 }} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole("button", { name: "6 practice points to review" }));
    expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole("button", { name: "6 practice points to review" }));
    expect(await screen.findByText(/^review/)).toBeInTheDocument();
  });

  it("goes on with a review left open, without starting another", async () => {
    show(<FlashcardsCard cards={plan(0)} review={{ due: 6, open_review_id: 12 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Continue your review" }));
    expect(screen.getByText("review ?id=12")).toBeInTheDocument();
    expect(startReview).not.toHaveBeenCalled();
  });
});
