import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { keyPaths } from "../../test/localeKeys";
import { effectsRun } from "../../test/effectsRun";
import { shellRoute } from "../../test/routeTable";
import { TRAINING } from "../../test/trainingData";

vi.mock("../../api/examPrep", () => ({
  resumeExamSession: vi.fn(),
  completeExamSession: vi.fn(),
  saveExamDraft: vi.fn(),
  saveExamDraftOnHide: vi.fn(),
  regradeExamResponse: vi.fn(),
  unblockTraining: vi.fn(),
}));

import { completeExamSession, resumeExamSession, saveExamDraft, unblockTraining } from "../../api/examPrep";
import TrainingWriting from "../TrainingWriting";

const draft = (text, seq = 4) => ({ ...TRAINING, drafts: { 301: { text, seq } } });
const RESULT = {
  section: "EE",
  kind: "training",
  score: 14,
  max_score: 20,
  percentage: 70,
  cefr_estimate: "",
  timed: false,
  pause_count: 0,
  status: "done",
  tasks: [
    {
      exercise_id: 301,
      response_id: 9,
      task_number: 1,
      title: "Message à Lina",
      word_min: 60,
      word_max: 120,
      text: "Salut Lina",
      word_count: 2,
      grading_status: "done",
      grading: { score: 14, max_score: 20, feedback_fr: "Bien.", errors: [] },
      stalled: false,
    },
  ],
};

const renderPage = (state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/exam-prep/EE/training/12", state }]}>
      <Routes>
        <Route path="/exam-prep/EE/training/:sessionId" element={<TrainingWriting />} />
        <Route path="/exam-prep/:section/training" element={<p>Training start</p>} />
      </Routes>
    </MemoryRouter>,
  );
const area = () => screen.findByRole("textbox", { name: "Your text for task 1" });
const finishButton = () => screen.getByRole("button", { name: "Get it marked" });

beforeEach(() => {
  vi.clearAllMocks();
  resumeExamSession.mockResolvedValue({ data: structuredClone(TRAINING) });
  saveExamDraft.mockImplementation((id, { seq }) => Promise.resolve({ data: { saved_seq: seq, stored: true } }));
  completeExamSession.mockResolvedValue({ data: RESULT });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("TrainingWriting", () => {
  it("is in focus on the sky", () => {
    expect(shellRoute("exam-prep/EE/training/:sessionId")).toEqual({
      element: "<Surface sky focus><TrainingWriting /></Surface>",
      inGroup: false,
    });
  });

  it("shows the task, the help and the writing, with no timer and no pause", async () => {
    renderPage();
    expect(await area()).toHaveValue("");
    expect(screen.getByRole("heading", { level: 1, name: "Writing training" })).toBeInTheDocument();
    expect(screen.getByText(TRAINING.exercises[0].prompt_fr)).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Help" })).toBeInTheDocument();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByRole("button", { name: /pause/i })).toBeNull();
    // Nothing to mark yet.
    expect(finishButton()).toBeDisabled();
  });

  it("puts a phrase at the end of a text not touched yet, then at the caret, and keeps focus there", async () => {
    resumeExamSession.mockResolvedValue({ data: draft("Salut Lina !") });
    renderPage();
    const text = await area();
    await userEvent.click(screen.getByRole("button", { name: /Je t'écris/ }));
    expect(text).toHaveValue("Salut Lina ! Je t'écris pour te proposer ");
    expect(text).toHaveFocus();

    text.setSelectionRange(0, 5);
    await userEvent.click(screen.getByRole("button", { name: "Explain" }));
    await userEvent.click(screen.getByRole("button", { name: /Je suis désolé/ }));
    // After the selection: nothing the learner wrote is replaced.
    expect(text).toHaveValue("Salut Je suis désolé, mais  Lina ! Je t'écris pour te proposer ");
    expect(text.selectionStart).toBe("Salut Je suis désolé, mais ".length);
  });

  it("sends the text as it is now with I'm stuck, and a failure leaves the phrases usable", async () => {
    unblockTraining.mockRejectedValue({ response: { status: 503 } });
    renderPage();
    const text = await area();
    fireEvent.change(text, { target: { value: "Salut" } });
    await userEvent.click(screen.getByRole("button", { name: "I'm stuck" }));
    expect(unblockTraining).toHaveBeenCalledWith(301, "Salut");
    expect(screen.getByText(en.examTraining.stuck.failed)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Je t'écris/ }));
    expect(text).toHaveValue("Salut Je t'écris pour te proposer ");
  });

  it("does not add a phrase to a full text", async () => {
    resumeExamSession.mockResolvedValue({ data: draft("a".repeat(4990)) });
    renderPage();
    const text = await area();
    await userEvent.click(screen.getByRole("button", { name: /Je t'écris/ }));
    expect(text).toHaveValue("a".repeat(4990));
    expect(screen.getByText("Your text is too long to add this phrase.")).toBeInTheDocument();
  });

  it("saves above the stored draft, asks once, then shows the marking as done with help", async () => {
    resumeExamSession.mockResolvedValue({ data: draft("Salut", 4) });
    renderPage();
    fireEvent.change(await area(), { target: { value: "Salut Lina" } });
    await userEvent.click(finishButton());
    const dialog = await screen.findByRole("dialog", { name: "Get your text marked?" });
    expect(dialog).toHaveTextContent("Your text has 2 words, the task asks for 60 to 120.");
    expect(completeExamSession).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Get it marked" }));

    expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
    expect(saveExamDraft).toHaveBeenCalledWith("12", { exerciseId: 301, text: "Salut Lina", seq: 5 });
    expect(saveExamDraft.mock.invocationCallOrder[0]).toBeLessThan(completeExamSession.mock.invocationCallOrder[0]);
    expect(screen.queryByText(/timer/i)).toBeNull();
    expect(screen.queryByText(/Estimated level/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Another training" })).toHaveAttribute("href", "/exam-prep/EE/training");
    expect(screen.getByRole("region", { name: "Writing training" })).toHaveFocus();
  });

  it("does not end the session while the text is not saved", async () => {
    saveExamDraft.mockRejectedValue(new Error("offline"));
    renderPage();
    fireEvent.change(await area(), { target: { value: "Salut Lina" } });
    await userEvent.click(finishButton());
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Get it marked" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(en.examMode.writing.saveFailed);
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("asks before a reload only while text is not saved", async () => {
    renderPage();
    const text = await area();
    await effectsRun();
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    fireEvent.change(text, { target: { value: "Salut" } });
    await waitFor(() => expect(leave()).toBe(true));
  });

  it("shows the result of a session ended somewhere else", async () => {
    resumeExamSession.mockResolvedValueOnce({ data: draft("Salut") });
    completeExamSession.mockRejectedValue({ response: { status: 400 } });
    renderPage();
    await area();
    resumeExamSession.mockResolvedValue({ data: { completed: true, session_id: 12, result: RESULT } });
    await userEvent.click(finishButton());
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Get it marked" }));
    expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
  });

  it("offers to try again when the marking could not be started", async () => {
    resumeExamSession.mockResolvedValue({ data: draft("Salut") });
    completeExamSession.mockRejectedValueOnce({ response: { status: 500 } });
    renderPage();
    await area();
    await userEvent.click(finishButton());
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Get it marked" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examTraining.completeFailed);
    await userEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
  });

  it.each([
    ["an exam", { data: { ...TRAINING, kind: "exam_short" } }],
    ["an exam's result", { data: { completed: true, result: { ...RESULT, kind: "exam_full" } } }],
  ])("does not open %s", async (_, reply) => {
    resumeExamSession.mockResolvedValue(reply);
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examTraining.notFound);
    expect(screen.queryByRole("button", { name: en.common.retry })).toBeNull();
  });

  it("loads again after a failure", async () => {
    resumeExamSession.mockRejectedValueOnce(new Error("network"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: en.common.retry }));
    expect(await area()).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Writing training" })).toHaveFocus();
  });

  it("going on writing while the text is being saved ends nothing", async () => {
    let saved;
    saveExamDraft.mockReturnValue(new Promise((resolve) => (saved = resolve)));
    renderPage();
    fireEvent.change(await area(), { target: { value: "Salut Lina" } });
    await userEvent.click(finishButton());
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Get it marked" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep writing" }));
    saved({ data: { saved_seq: 1, stored: true } });
    await effectsRun();
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(await area()).toHaveValue("Salut Lina");
  });

  it("leaving saves the text first", async () => {
    renderPage();
    fireEvent.change(await area(), { target: { value: "Salut" } });
    await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
    expect(await screen.findByText("Training start")).toBeInTheDocument();
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the bar", () => userEvent.click(screen.getByRole("link", { name: en.exercise.leave }))],
    ["Back", async () => fireEvent.popState(window)],
  ])("leaving by %s asks when the text cannot be saved", async (_, go) => {
    saveExamDraft.mockRejectedValue(new Error("offline"));
    renderPage();
    fireEvent.change(await area(), { target: { value: "Salut" } });
    await effectsRun();
    await go();
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep writing" }));
    expect(await area()).toHaveValue("Salut");
    await go();
    await userEvent.click(await screen.findByRole("button", { name: "Leave anyway" }));
    expect(await screen.findByText("Training start")).toBeInTheDocument();
  });

  it("links to the marking of the text it replaced", async () => {
    renderPage({ replaced: 11 });
    expect(await screen.findByRole("link", { name: "See its marking" })).toHaveAttribute("href", "/exam-prep/EE/training/11");
  });

  it("has every word in both languages, with no long dash", () => {
    expect(keyPaths(fr.examTraining)).toEqual(keyPaths(en.examTraining));
    expect(JSON.stringify([en.examTraining, fr.examTraining])).not.toMatch(/[\u2013\u2014]/);
  });
});
