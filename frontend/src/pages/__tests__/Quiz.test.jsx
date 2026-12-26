import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const auth = vi.hoisted(() => ({ user: { username: "camille", target_language: "fr" } }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../api/practice", () => ({
  startQuiz: vi.fn(),
  submitAnswer: vi.fn(),
  completeQuiz: vi.fn(),
}));
vi.mock("../../api/progress", () => ({ completeLesson: vi.fn() }));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));
vi.mock("../../hooks/useResumeSession", () => ({ markActivity: vi.fn(), clearActivity: vi.fn() }));
// The test fixes the question types: the questions come through as sent.
vi.mock("../../utils/quizEnhancer", () => ({ enhanceQuestions: vi.fn((qs) => qs) }));

import { startQuiz, submitAnswer, completeQuiz } from "../../api/practice";
import { completeLesson } from "../../api/progress";
import { markActivity, clearActivity } from "../../hooks/useResumeSession";
import { enhanceQuestions } from "../../utils/quizEnhancer";
import { shellRoute } from "../../test/routeTable";
import Quiz from "../Quiz";
import { frenchSpaces } from "../../lib/text";

const Q1 = {
  id: "q1",
  type: "mcq",
  prompt: "Que veut dire « la brioche » ?",
  options: ["the bun", "the bread", "the brioche", "the cake"],
  correct_answer: "the brioche",
};
const Q2 = { id: "q2", type: "translate", prompt: "Translate: the plum", correct_answer: "la prune" };
const RIGHT = { q1: "the brioche", q2: "la prune" };
const WHY = { q1: "Une brioche est un pain sucré.", q2: "" };

const ODD = {
  id: "odd_1",
  type: "odd_one_out",
  words: [
    { text: "pomme", isOdd: false },
    { text: "poire", isOdd: false },
    { text: "vélo", isOdd: true },
    { text: "prune", isOdd: false },
  ],
  category: "fruits",
  correct_answer: "vélo",
};

function Where() {
  const location = useLocation();
  return <p>at {location.pathname}</p>;
}

function open() {
  return render(
    <MemoryRouter initialEntries={["/practice/quiz/3"]}>
      <Routes>
        <Route
          path="/practice/quiz/:lessonId"
          element={
            <>
              <Quiz />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const region = () => screen.getByRole("region");

// Choose an option of the first question by its key.
async function chooseByKey(user, key) {
  await screen.findByRole("group", { name: en.practice.quiz.choices });
  await user.keyboard(key);
}

// Answer the first question wrong (key 2), the second right, and go on to
// the end.
async function playThrough(user) {
  await chooseByKey(user, "2");
  await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
  await user.type(await screen.findByRole("textbox"), "la prune{Enter}");
  await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
  return screen.findByRole("heading", { name: en.exercise.end.title });
}

const keys = (o, prefix = "") =>
  Object.entries(o)
    .flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
    .sort();

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  auth.user = { username: "camille", target_language: "fr" };
  enhanceQuestions.mockImplementation((qs) => qs);
  startQuiz.mockImplementation(() =>
    Promise.resolve({ data: { session_id: "s1", questions: structuredClone([Q1, Q2]) } }),
  );
  submitAnswer.mockImplementation((_session, id, answer) =>
    Promise.resolve({ data: { is_correct: answer === RIGHT[id], correct_answer: RIGHT[id], explanation: WHY[id] } }),
  );
  completeQuiz.mockResolvedValue({
    data: { score: 1, total_questions: 2, lesson_title: "Au marché", xp_earned: 10 },
  });
  completeLesson.mockResolvedValue({ data: { next_lesson: { id: 5 }, xp_earned: 20 } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Quiz", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("practice/quiz/:lessonId")).toEqual({
      element: "<Surface sky focus><Quiz /></Surface>",
      inGroup: false,
    });
  });

  it("asks a choice question with the answer buttons; key 2 chooses the second", async () => {
    const user = userEvent.setup();
    open();
    const group = await screen.findByRole("group", { name: en.practice.quiz.choices });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(Q1.options);
    expect(screen.getByRole("region", { name: Q1.prompt })).toBeInTheDocument();
    expect(startQuiz).toHaveBeenCalledWith("3");
    await user.keyboard("2");
    expect(submitAnswer).toHaveBeenCalledWith("s1", "q1", "the bread");
    expect(markActivity).toHaveBeenCalledWith(expect.any(String), "/practice/quiz/3");
  });

  it("shows Right or Not quite with the right answer and the why; focus on the card", async () => {
    const user = userEvent.setup();
    open();
    await chooseByKey(user, "2");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(within(region()).getByText("the bread").closest("del")).not.toBeNull();
    expect(within(region()).getByText("the brioche").closest("ins")).not.toBeNull();
    expect(screen.getByText(WHY.q1)).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
    const group = screen.getByRole("group", { name: en.practice.quiz.choices });
    for (const button of within(group).getAllByRole("button")) expect(button).toBeDisabled();
  });

  it("says so while an answer is on its way, and takes one answer only", async () => {
    const user = userEvent.setup();
    submitAnswer.mockReturnValue(new Promise(() => {}));
    open();
    await chooseByKey(user, "2");
    expect(screen.getByRole("status")).toHaveTextContent(en.practice.quiz.checking);
    await user.keyboard("3");
    expect(submitAnswer).toHaveBeenCalledTimes(1);
  });

  it("an answer that cannot be sent says so and lets the learner answer again", async () => {
    const user = userEvent.setup();
    submitAnswer.mockRejectedValueOnce(new Error("offline"));
    open();
    await chooseByKey(user, "2");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.quiz.answerError);
    await user.keyboard("3");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submitAnswer).toHaveBeenLastCalledWith("s1", "q1", "the brioche");
  });

  it("Enter continues once after the answer", async () => {
    const user = userEvent.setup();
    open();
    await chooseByKey(user, "2");
    await screen.findByText(en.exercise.feedback.wrong);
    await waitFor(() => expect(region()).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: Q2.prompt })).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("region", { name: Q2.prompt })).toBeInTheDocument();
    expect(completeQuiz).not.toHaveBeenCalled();
    expect(submitAnswer).toHaveBeenCalledTimes(1);
  });

  it("a text question takes focus in its field; Enter there checks and does not continue", async () => {
    const user = userEvent.setup();
    open();
    await chooseByKey(user, "3");
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    const field = await screen.findByRole("textbox", { name: en.practice.quiz.translateLabel });
    expect(field).toHaveFocus();
    await user.type(field, "la prune{Enter}");
    expect(submitAnswer).toHaveBeenCalledTimes(2);
    expect(submitAnswer).toHaveBeenLastCalledWith("s1", "q2", "la prune");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: Q2.prompt })).toBeInTheDocument();
    expect(completeQuiz).not.toHaveBeenCalled();
  });

  // Check stays focusable while it works, so a failed check leaves focus on it.
  it("Check keeps focus while it checks and after a check that fails", async () => {
    const user = userEvent.setup();
    startQuiz.mockResolvedValue({ data: { session_id: "s1", questions: structuredClone([Q2]) } });
    let fail;
    submitAnswer.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    open();
    await user.type(await screen.findByRole("textbox"), "la prune");
    const check = screen.getByRole("button", { name: en.practice.quiz.check });
    await user.click(check);
    expect(check).toHaveFocus();
    expect(check).toHaveAttribute("aria-disabled", "true");
    expect(check).toBeEnabled();
    await user.click(check);
    expect(submitAnswer).toHaveBeenCalledTimes(1);

    fail(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.quiz.answerError);
    expect(check).toHaveFocus();
    expect(check).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("textbox")).toHaveValue("la prune");
  });

  it("an empty text answer cannot be checked", async () => {
    const user = userEvent.setup();
    startQuiz.mockResolvedValue({ data: { session_id: "s1", questions: structuredClone([Q2]) } });
    open();
    await user.type(await screen.findByRole("textbox"), "   {Enter}");
    expect(screen.getByRole("button", { name: en.practice.quiz.check })).toBeDisabled();
    expect(submitAnswer).not.toHaveBeenCalled();
  });

  it("an enhanced question is scored in the browser, with no request", async () => {
    const user = userEvent.setup();
    enhanceQuestions.mockImplementation(() => [structuredClone(ODD), structuredClone(Q2)]);
    open();
    await user.click(await screen.findByRole("button", { name: "vélo" }));
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(submitAnswer).not.toHaveBeenCalled();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
  });

  it("a long option wraps inside the card's width", async () => {
    open();
    const group = await screen.findByRole("group", { name: en.practice.quiz.choices });
    expect(group.closest(".max-w-xl")).toHaveClass("mx-auto", "w-full");
  });

  it("a wrong pick in the browser's questions is struck through, in the feedback and at the end", async () => {
    const user = userEvent.setup();
    const SPOT = {
      id: "error_2",
      type: "error_detect",
      words: [
        { text: "Je", isError: false },
        { text: "mangeons", isError: true },
        { text: "une", isError: false },
        { text: "prune", isError: false },
      ],
      correctWord: "mange",
      correct_answer: "mange",
    };
    const HEAR = {
      id: "listen_3",
      type: "listen_choose",
      word: "la poire",
      options: ["la pomme", "la poire", "la prune", "la pêche"],
      correct_answer: "la poire",
    };
    enhanceQuestions.mockImplementation(() => [structuredClone(ODD), SPOT, HEAR]);
    completeQuiz.mockResolvedValue({ data: { score: 0, total_questions: 3, lesson_title: "Au marché", xp_earned: 0 } });
    open();
    await user.click(await screen.findByRole("button", { name: "pomme" }));
    await screen.findByText(en.exercise.feedback.wrong);
    expect(within(region()).getAllByText("pomme").some((n) => n.closest("del"))).toBe(true);
    expect(within(region()).getAllByText("vélo").some((n) => n.closest("ins"))).toBe(true);
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    await user.click(await screen.findByRole("button", { name: "une" }));
    await screen.findByText(en.exercise.feedback.wrong);
    expect(within(region()).getAllByText("une").some((n) => n.closest("del"))).toBe(true);
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    await user.click(await screen.findByRole("button", { name: "la prune" }));
    await screen.findByText(en.exercise.feedback.wrong);
    expect(within(region()).getAllByText("la prune").some((n) => n.closest("del"))).toBe(true);
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    await screen.findByRole("heading", { name: en.exercise.end.title });
    await user.click(screen.getByRole("button", { name: en.practice.quiz.showAnswers }));
    const items = within(screen.getByRole("list", { name: en.practice.quiz.answers })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("del")?.textContent.trim())).toEqual([
      `${en.exercise.feedback.given} pomme`,
      `${en.exercise.feedback.given} une`,
      `${en.exercise.feedback.given} la prune`,
    ]);
    expect(screen.queryByText(en.practice.quiz.wrongPick)).toBeNull();
  });

  it("ends with the score, the answers on demand, Next lesson and Again", async () => {
    const user = userEvent.setup();
    open();
    await playThrough(user);
    await waitFor(() => expect(region()).toHaveFocus());
    expect(completeQuiz).toHaveBeenCalledWith("s1");
    expect(completeLesson).toHaveBeenCalledWith("3", 1, 2);
    expect(screen.getByText("1 of 2 right")).toBeInTheDocument();
    expect(screen.getByText("Au marché")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.practice.quiz.nextLesson })).toHaveAttribute("href", "/lesson/5");
    expect(screen.getByRole("button", { name: en.exercise.end.again })).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: en.practice.quiz.showAnswers });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    await user.click(toggle);
    const list = screen.getByRole("list", { name: en.practice.quiz.answers });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("the bread").closest("del")).not.toBeNull();
    expect(within(items[1]).getByText("la prune")).toHaveClass("text-ok");
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(clearActivity).toHaveBeenCalled();
  });

  it("Again starts a new quiz in place: same address, focus on the new card", async () => {
    const user = userEvent.setup();
    open();
    await playThrough(user);
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    expect(await screen.findByRole("region", { name: Q1.prompt })).toBeInTheDocument();
    expect(startQuiz).toHaveBeenCalledTimes(2);
    expect(screen.getByText("at /practice/quiz/3")).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
  });

  it("Leave and the way back go to the lesson", async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/lesson/3");
    await playThrough(user);
    expect(screen.getByRole("link", { name: en.practice.quiz.backToLesson })).toHaveAttribute("href", "/lesson/3");
  });

  it("a quiz that cannot start shows the error with Retry", async () => {
    const user = userEvent.setup();
    startQuiz.mockRejectedValueOnce({ response: { data: { detail: "Cette leçon n'a pas de quiz." } } });
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Cette leçon n'a pas de quiz.");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/lesson/3");
    expect(region()).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("region", { name: Q1.prompt })).toBeInTheDocument();
    expect(startQuiz).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it("a quiz that cannot start, with no word from the server, says so in its own line", async () => {
    startQuiz.mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.quiz.startError);
  });

  it("a quiz that cannot be completed shows the error with Retry, which completes again", async () => {
    const user = userEvent.setup();
    completeQuiz.mockRejectedValueOnce(new Error("offline"));
    open();
    await chooseByKey(user, "2");
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    await user.type(await screen.findByRole("textbox"), "la prune{Enter}");
    await user.click(await screen.findByRole("button", { name: en.practice.quiz.continue }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.quiz.completeError);
    await waitFor(() => expect(region()).toHaveFocus());
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(completeQuiz).toHaveBeenCalledTimes(2);
    expect(submitAnswer).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it("a failed lesson completion still shows the result", async () => {
    const user = userEvent.setup();
    completeLesson.mockRejectedValue(new Error("offline"));
    open();
    await playThrough(user);
    expect(screen.getByText("1 of 2 right")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: en.practice.quiz.nextLesson })).toBeNull();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(clearActivity).toHaveBeenCalled();
  });

  it("a learner of English gets the questions as sent", async () => {
    auth.user = { username: "camille", target_language: "en" };
    open();
    expect(await screen.findByRole("region", { name: Q1.prompt })).toBeInTheDocument();
    expect(enhanceQuestions).not.toHaveBeenCalled();
  });

  it("a learner of French gets the enhanced questions", async () => {
    open();
    await screen.findByRole("region", { name: Q1.prompt });
    expect(enhanceQuestions).toHaveBeenCalledTimes(1);
  });

  describe("the quiz of a French note", () => {
    const NOTE_Q = {
      id: "n1",
      type: "mcq",
      source: "llm",
      prompt: "Que veut dire « bosser » ?",
      options: ["travailler", "dormir", "manger", "courir"],
      correct_answer: "travailler",
    };
    beforeEach(() => {
      startQuiz.mockResolvedValue({ data: { session_id: "s1", note_id: 12, questions: [NOTE_Q] } });
      submitAnswer.mockResolvedValue({
        data: { is_correct: false, correct_answer: "travailler", explanation: "Mot familier." },
      });
      completeQuiz.mockResolvedValue({
        data: { score: 0, total_questions: 1, lesson_title: "Quiz : Au bureau", xp_earned: 0 },
      });
    });

    it("asks the questions as sent: pairs and the odd word need English answers", async () => {
      open();
      await screen.findByRole("region", { name: frenchSpaces(NOTE_Q.prompt, "fr") });
      expect(enhanceQuestions).not.toHaveBeenCalled();
    });

    it("is marked as French: question, choices, result and the answers at the end", async () => {
      const user = userEvent.setup();
      open();
      expect(await screen.findByRole("heading", { name: frenchSpaces(NOTE_Q.prompt, "fr") })).toHaveAttribute("lang", "fr");
      for (const name of NOTE_Q.options) {
        expect(screen.getByRole("button", { name })).toHaveAttribute("lang", "fr");
      }
      await chooseByKey(user, "2");
      const why = (await screen.findAllByText("Mot familier.")).find((el) => el.tagName === "P");
      expect(why).toHaveAttribute("lang", "fr");
      const result = () => within(region());
      expect(result().getByText("dormir")).toHaveAttribute("lang", "fr");
      expect(result().getByText("travailler")).toHaveAttribute("lang", "fr");

      await user.click(screen.getByRole("button", { name: en.practice.quiz.continue }));
      expect(await screen.findByText("Quiz : Au bureau")).toHaveAttribute("lang", "fr");
      await user.click(screen.getByRole("button", { name: en.practice.quiz.showAnswers }));
      expect(screen.getByText(NOTE_Q.prompt)).toHaveAttribute("lang", "fr");
      expect(screen.getByText("dormir")).toHaveAttribute("lang", "fr");
    });

    it("keeps the French signs with their word on screen, and sends the choice as written", async () => {
      const user = userEvent.setup();
      const question = { ...NOTE_Q, prompt: "Il dit ?", options: ["Tu viens ?", "Non : jamais"] };
      startQuiz.mockResolvedValue({ data: { session_id: "s1", note_id: 12, questions: [question] } });
      submitAnswer.mockResolvedValue({
        data: { is_correct: false, correct_answer: "Tu viens ?", explanation: "On dit : tu viens." },
      });
      open();
      expect((await screen.findByText("Il dit ?")).textContent).toBe("Il dit\u00a0?");
      expect(screen.getByRole("button", { name: "Tu viens\u00a0?" })).toBeInTheDocument();
      await chooseByKey(user, "2");
      expect(submitAnswer).toHaveBeenCalledWith("s1", "n1", "Non : jamais");
      await screen.findByRole("button", { name: en.practice.quiz.continue });
      for (const shown of ["Non\u00a0: jamais", "Tu viens\u00a0?", "On dit\u00a0: tu viens."]) {
        expect(region().querySelector(".mt-6").textContent).toContain(shown);
      }
      await user.click(screen.getByRole("button", { name: en.practice.quiz.continue }));
      expect((await screen.findByText("Quiz : Au bureau")).textContent).toBe("Quiz\u00a0: Au bureau");
      await user.click(screen.getByRole("button", { name: en.practice.quiz.showAnswers }));
      const list = screen.getByRole("list", { name: en.practice.quiz.answers });
      for (const shown of ["Il dit\u00a0?", "Non\u00a0: jamais", "Tu viens\u00a0?"]) expect(list.textContent).toContain(shown);
    });
  });

  it("a lesson's quiz says nothing about the language of its questions", async () => {
    const user = userEvent.setup();
    open();
    await chooseByKey(user, "2");
    await screen.findByRole("button", { name: en.practice.quiz.continue });
    expect(region().querySelector("[lang]")).toBeNull();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keys(fr.practice.quiz)).toEqual(keys(en.practice.quiz));
    await i18n.changeLanguage("fr");
    open();
    expect(await screen.findByRole("group", { name: fr.practice.quiz.choices })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: fr.practice.quiz.title })).toBeInTheDocument();
    expect(fr.practice.quiz.showAnswers).toMatch(/\btes\b/);
  });
});
