import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

const authValue = { user: { username: "ada", target_language: "fr" } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../api/core", () => ({
  getReview: vi.fn(),
  answerReview: vi.fn(),
  reviewFeedback: vi.fn(),
  getReviewSummary: vi.fn(),
  startReview: vi.fn(),
  listFollowUps: vi.fn(),
  askFollowUp: vi.fn(),
  getFollowUp: vi.fn(),
  answerFollowUp: vi.fn(),
}));

import { shellRoute } from "../../test/routeTable";
import Review from "../Review";
import {
  answerReview,
  getReview,
  getReviewSummary,
  reviewFeedback,
  startReview,
  listFollowUps,
} from "../../api/core";

const review = (over = {}) => ({
  id: 5,
  mode: "due",
  date: "2026-12-01",
  items: [
    { id: "q1", kind: "mcq", prompt: "\"actuellement\" means", options: ["actually", "currently"] },
    { id: "q2", kind: "short", prompt: "Écrivez : the bread" },
  ],
  steps: ["Found 2 due points", "1 came back from your mistakes"],
  summary: { answered: 0, total: 2, score: 0 },
  feedback: { not_useful: [] },
  still_due: 2,
  due_found: 2,
  ...over,
});
const reply = (over) => ({ data: review(over) });
const answered = (given, correct, expected, extra = {}) => ({
  given,
  correct,
  expected,
  explanation: "",
  ...extra,
});

function Where() {
  const location = useLocation();
  return <p>at {location.pathname + location.search}</p>;
}

function renderReview(path = "/today/review?id=5") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/today/review" element={<><Review /><Where /></>} />
        <Route path="/today" element={<p>today page</p>} />
        <Route path="/today" element={<p>today page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  getReview.mockReset();
  answerReview.mockReset();
  reviewFeedback.mockReset();
  getReviewSummary.mockReset();
  startReview.mockReset();
  localStorage.clear();
  getReview.mockResolvedValue(reply());
  getReviewSummary.mockResolvedValue({
    data: { due: 3, next_due_at: null, has_practised: true, open_review_id: null },
  });
  listFollowUps.mockReset();
  listFollowUps.mockResolvedValue({ data: { followups: [], remaining: 10 } });
  authValue.user.target_language = "fr";
  await i18n.changeLanguage("en");
});

describe("Review", () => {
  it("renders the title, the count, the steps and the questions", async () => {
    renderReview();
    expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeInTheDocument();
    expect(getReview).toHaveBeenCalledWith(5);
    expect(screen.getByText("2 due")).toBeInTheDocument();
    const steps = screen.getByRole("list", { name: "How this review was made" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Found 2 due points",
      "1 came back from your mistakes",
    ]);
    expect(screen.getByText("\"actuellement\" means")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "currently" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Écrivez : the bread" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|\u2014/u);
  });

  it("says how many points were due, not how many the review holds", async () => {
    getReview.mockResolvedValue(reply({ due_found: 15, steps: ["Found 15 due points, practising 2"] }));
    renderReview();
    expect(await screen.findByText("15 due")).toBeInTheDocument();
    expect(screen.queryByText("2 due")).not.toBeInTheDocument();
    expect(screen.getByText("Found 15 due points, practising 2")).toBeInTheDocument();
  });

  it("moves focus to the card once the review arrives", async () => {
    renderReview();
    await screen.findByRole("list", { name: "Questions" });
    await waitFor(() => expect(screen.getByRole("region", { name: "Review" })).toHaveFocus());
  });

  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("today/review")).toEqual({
      element: "<Surface sky focus><Review /></Surface>",
      inGroup: false,
    });
  });

  it("its bar counts the answers and Leave goes to Today", async () => {
    answerReview.mockResolvedValueOnce({
      data: {
        correct: true,
        result: answered("currently", true, "currently"),
        summary: { answered: 1, total: 2, score: 1 },
      },
    });
    renderReview();
    expect(await screen.findByText("0 of 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "currently" }));
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/today");
  });

  it("loading is one quiet status line", () => {
    getReview.mockReturnValue(new Promise(() => {}));
    renderReview();
    expect(screen.getByRole("status")).toHaveTextContent(en.review.loading);
  });

  it("writes the steps in once per review", async () => {
    const { unmount } = renderReview();
    const steps = await screen.findByRole("list", { name: "How this review was made" });
    expect(within(steps).getAllByRole("listitem")[0]).toHaveClass("motion-pen");
    unmount();
    renderReview();
    const again = await screen.findByRole("list", { name: "How this review was made" });
    expect(within(again).getAllByRole("listitem")[0]).not.toHaveClass("motion-pen");
  });

  it("lets the questions rise in with a stagger", async () => {
    renderReview();
    const questions = await screen.findByRole("list", { name: "Questions" });
    const items = within(questions).getAllByRole("listitem");
    expect(items[0]).toHaveClass("motion-rise");
    expect(items[1].style.getPropertyValue("--motion-delay")).toBe("60ms");
  });

  it("answers through the API and updates the end line", async () => {
    answerReview.mockResolvedValueOnce({
      data: {
        correct: true,
        result: answered("currently", true, "currently"),
        summary: { answered: 1, total: 2, score: 1 },
      },
    });
    answerReview.mockResolvedValueOnce({
      data: {
        correct: false,
        result: answered("bread", false, "le pain", { explanation: "Pain is masculine.", trap_title: "pain, not bread" }),
        summary: { answered: 2, total: 2, score: 1 },
      },
    });
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "currently" }));
    expect(answerReview).toHaveBeenCalledWith(5, "q1", "currently");
    expect(await screen.findByText("Correct")).toBeInTheDocument();
    expect(screen.queryByText(/answered,/)).not.toBeInTheDocument();
    expect(getReviewSummary).not.toHaveBeenCalled();

    await userEvent.type(screen.getByRole("textbox", { name: "Écrivez : the bread" }), "bread");
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(answerReview).toHaveBeenLastCalledWith(5, "q2", "bread");
    const line = await screen.findByText("2 of 2 answered, 1 right");
    expect(line).toHaveClass("motion-pen");
    expect(screen.getByText("pain, not bread")).toBeInTheDocument();
    expect(screen.getByText("bread").closest("s")).toHaveClass("motion-strike");
  });

  it("offers Review again with what is still due once every question is answered", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est féminin." }],
        summary: { answered: 0, total: 1, score: 0 },
      }),
    );
    answerReview.mockResolvedValue({
      data: { correct: true, result: answered(false, true, false), summary: { answered: 1, total: 1, score: 1 } },
    });
    startReview.mockResolvedValue({ data: { id: 6 } });
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "False" }));
    const again = await screen.findByRole("button", { name: "Review again" });
    expect(again.parentElement).toHaveTextContent("Review again · 3 still due");

    getReview.mockResolvedValue(reply({ id: 6, steps: ["Found 3 due points"] }));
    await userEvent.click(again);
    expect(startReview).toHaveBeenCalledWith("due");
    expect(await screen.findByText("at /today/review?id=6")).toBeInTheDocument();
    expect(await screen.findByText("Found 3 due points")).toBeInTheDocument();
    expect(getReview).toHaveBeenLastCalledWith(6);
    // The Review again link is gone: the new review's card takes focus.
    await waitFor(() => expect(screen.getByRole("region", { name: "Review" })).toHaveFocus());
  });

  it("stays on Today when Leave is pressed while Review again is starting", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est féminin.", answer: answered(false, true, false) }],
        summary: { answered: 1, total: 1, score: 1 },
      }),
    );
    let started;
    startReview.mockReturnValue(new Promise((resolve) => (started = resolve)));
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "Review again" }));
    await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
    expect(await screen.findByText("today page")).toBeInTheDocument();

    started({ data: { id: 6 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("today page")).toBeInTheDocument();
    expect(getReview).not.toHaveBeenCalledWith(6);
  });

  it("shows when the next review is once nothing is still due", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est féminin.", answer: answered(false, true, false) }],
        summary: { answered: 1, total: 1, score: 1 },
        still_due: 0,
      }),
    );
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(12, 0, 0, 0);
    getReviewSummary.mockResolvedValue({
      data: { due: 0, next_due_at: tomorrow.toISOString(), has_practised: true, open_review_id: null },
    });
    renderReview();
    expect(await screen.findByText("Nothing due. Next review tomorrow")).toBeInTheDocument();
    // A review finished before this visit is shown, not written in again.
    expect(screen.getByText("1 of 1 answered, 1 right")).not.toHaveClass("motion-pen");
    expect(screen.queryByRole("button", { name: "Review again" })).not.toBeInTheDocument();
  });

  it("says so when there is nothing to review again after all", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est féminin.", answer: answered(false, true, false) }],
        summary: { answered: 1, total: 1, score: 1 },
      }),
    );
    startReview.mockRejectedValue({ response: { status: 409 } });
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "Review again" }));
    expect(await screen.findByText("Nothing to review right now.")).toBeInTheDocument();
  });

  it("sends Not useful for an answered question", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est féminin.", answer: answered(false, true, false) }],
        summary: { answered: 1, total: 1, score: 1 },
      }),
    );
    reviewFeedback.mockResolvedValue({ data: { not_useful: ["q1"] } });
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "Not useful" }));
    expect(reviewFeedback).toHaveBeenCalledWith(5, "q1", true);
    expect(await screen.findByText("Marked not useful")).toBeInTheDocument();
  });

  it("goes back to Today when the review is not found", async () => {
    getReview.mockRejectedValue({ response: { status: 404 } });
    renderReview();
    expect(await screen.findByText("today page")).toBeInTheDocument();
  });

  it("goes back to Today with an id that is not a number", async () => {
    renderReview("/today/review?id=abc");
    expect(await screen.findByText("today page")).toBeInTheDocument();
    expect(getReview).not.toHaveBeenCalled();
  });

  it("goes back to Today without an id", async () => {
    renderReview("/today/review");
    expect(await screen.findByText("today page")).toBeInTheDocument();
    expect(getReview).not.toHaveBeenCalled();
  });

  it("offers Retry when the review cannot be loaded", async () => {
    getReview.mockRejectedValueOnce(new Error("offline"));
    renderReview();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load this review.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Questions" })).toBeInTheDocument();
  });

  it("sends learners of English to Today", async () => {
    authValue.user.target_language = "en";
    renderReview();
    expect(await screen.findByText("today page")).toBeInTheDocument();
    expect(getReview).not.toHaveBeenCalled();
  });

  it("speaks French for a French interface", async () => {
    await i18n.changeLanguage("fr");
    renderReview();
    expect(await screen.findByRole("heading", { level: 1, name: "Révision" })).toBeInTheDocument();
    expect(screen.getByText("2 à revoir")).toBeInTheDocument();
  });
});

describe("Review follow-ups", () => {
  it("has an Ask panel under each question and none for a text", async () => {
    renderReview();
    const questions = await screen.findByRole("list", { name: "Questions" });
    expect(listFollowUps).toHaveBeenCalledWith("review", 5);
    expect(within(questions).getAllByRole("button", { name: "Ask" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Ask" })).toHaveLength(2);
  });

  it("shows the question's earlier threads collapsed", async () => {
    listFollowUps.mockResolvedValue({
      data: {
        followups: [
          {
            id: 1,
            item_id: "q2",
            kind: "ask",
            question: "Le or la?",
            hint: true,
            status: "done",
            steps: [],
            answer: "Pain is masculine.",
            blocks: [],
            practice: [],
            remaining: 9,
          },
        ],
        remaining: 9,
      },
    });
    renderReview();
    const questions = await screen.findByRole("list", { name: "Questions" });
    const second = within(questions).getAllByRole("listitem")[1];
    expect(await within(second).findByText("1 question asked")).toBeInTheDocument();
    expect(within(within(questions).getAllByRole("listitem")[0]).queryByText(/asked/)).not.toBeInTheDocument();
  });

  it("shows right answers given with help apart in the end line", async () => {
    getReview.mockResolvedValue(
      reply({
        items: [{ id: "q1", kind: "true_false", prompt: "Le pain est masculin." }],
        summary: { answered: 0, total: 1, score: 0, helped: 0 },
      }),
    );
    answerReview.mockResolvedValue({
      data: {
        correct: true,
        helped: true,
        result: answered(true, true, true, { helped: true }),
        summary: { answered: 1, total: 1, score: 1, helped: 1 },
      },
    });
    renderReview();
    await userEvent.click(await screen.findByRole("button", { name: "True" }));
    expect(await screen.findByText("1 of 1 answered, 1 right, 1 with help")).toBeInTheDocument();
  });
});
