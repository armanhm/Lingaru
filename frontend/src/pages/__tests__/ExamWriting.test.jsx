import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

vi.mock("../../api/examPrep", () => ({
  resumeExamSession: vi.fn(),
  submitExamResponse: vi.fn(),
  completeExamSession: vi.fn(),
  pauseExamSession: vi.fn(),
  unpauseExamSession: vi.fn(),
  saveExamDraft: vi.fn(),
  saveExamDraftOnHide: vi.fn(),
  regradeExamResponse: vi.fn(),
}));

import {
  completeExamSession,
  pauseExamSession,
  regradeExamResponse,
  resumeExamSession,
  saveExamDraft,
  unpauseExamSession,
} from "../../api/examPrep";
import ExamWriting from "../ExamWriting";
import ExamSessionPage from "../ExamSessionPage";
import { effectsRun } from "../../test/effectsRun";

const SERVER_NOW = "2026-12-22T10:00:00.000Z";
const after = (seconds) => new Date(Date.parse(SERVER_NOW) + seconds * 1000).toISOString();

const TASK_1 = {
  id: 301,
  title: "Message à Lina",
  task_number: 1,
  word_min: 60,
  word_max: 120,
  prompt_fr: "Vous écrivez un message à votre amie Lina pour l'inviter à votre anniversaire.",
  documents: [],
};
const TASK_2 = {
  id: 302,
  title: "Un souvenir",
  task_number: 2,
  word_min: 120,
  word_max: 150,
  prompt_fr: "Vous racontez sur un blog un voyage qui vous a marqué.",
  documents: [],
};
const TASK_3 = {
  id: 303,
  title: "Le télétravail",
  task_number: 3,
  word_min: 120,
  word_max: 180,
  prompt_fr: "Vous comparez les deux opinions puis vous donnez la vôtre.",
  documents: [
    { title: "Pour le télétravail", text: "Noé gagne une heure par jour sans transport." },
    { title: "Contre le télétravail", text: "Inès se sent seule loin de son équipe." },
  ],
};
const ALL = [TASK_1, TASK_2, TASK_3];

const clockKeys = (extra = {}) => ({
  timed: true,
  paused: false,
  paused_at: null,
  deadline_at: after(3600),
  started_at: SERVER_NOW,
  server_now: SERVER_NOW,
  pause_count: 0,
  remaining_seconds: 3600,
  elapsed_seconds: 0,
  ...extra,
});
const eeBody = (extra = {}) => {
  const exercises = extra.exercises ?? ALL;
  return {
    session_id: 91,
    section: "EE",
    kind: exercises.length === 1 ? "exam_task" : "exam_full",
    ...clockKeys(),
    position: 0,
    drawn: exercises.map((ex) => ({ exercise_id: ex.id, question_index: 0 })),
    exercises,
    drafts: {},
    ...extra,
  };
};
const pausedClock = () =>
  clockKeys({ paused: true, paused_at: after(20), server_now: after(20), remaining_seconds: 3580, elapsed_seconds: 20 });
const runningClock = () =>
  clockKeys({ deadline_at: after(3700), server_now: after(120), pause_count: 1, remaining_seconds: 3580, elapsed_seconds: 20 });

const taskResult = (ex, grading_status) => ({
  exercise_id: ex.id,
  response_id: ex.id + 1000,
  task_number: ex.task_number,
  title: ex.title,
  prompt_fr: ex.prompt_fr,
  documents: ex.documents,
  word_min: ex.word_min,
  word_max: ex.word_max,
  text: "",
  word_count: 0,
  grading_status,
  stalled: false,
  grading: null,
});
const writingResult = (status, grading_status) => ({
  section: "EE",
  kind: "exam_full",
  status,
  score: status === "done" ? 12 : null,
  max_score: 20,
  percentage: status === "done" ? 60 : null,
  cefr_estimate: status === "done" ? "B1" : null,
  time_used_seconds: 600,
  timed: true,
  pause_count: 0,
  tasks: ALL.map((ex) => taskResult(ex, grading_status)),
  xp_earned: 0,
});

// The result is up, still being graded.
const marking = async () => {
  await screen.findByRole("region", { name: "Tâche 1" });
  expect(screen.getByRole("status")).toHaveTextContent("Correction en cours…");
};

const httpError = (status, data = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    name: "AxiosError",
    response: { status, data },
  });

const savedAs = (_session, { seq }) => Promise.resolve({ data: { saved_seq: seq, stored: true } });
const words = (n) => Array.from({ length: n }, (_, i) => `mot${i}`).join(" ");

function renderAt(path = "/exam-prep/EE/exam/91", element = <ExamWriting />) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/exam-prep/:section/exam/:sessionId" element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

const area = () => screen.getByRole("textbox");
const taskHeading = (n) => screen.findByRole("heading", { name: `Tâche ${n}` });
const pauseButton = () => screen.getByRole("button", { name: "Mettre l'épreuve en pause" });
const pausePane = () => screen.getByRole("region", { name: "Épreuve en pause" });
const next = () => screen.getByRole("button", { name: "Tâche suivante" });
const previous = () => screen.getByRole("button", { name: "Tâche précédente" });
const finishButton = () => screen.getByRole("button", { name: "Terminer l'épreuve" });
const typeIn = (text) => fireEvent.change(area(), { target: { value: text } });

describe("ExamWriting", () => {
  beforeEach(() => {
    i18n.changeLanguage("fr");
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    window.history.replaceState(null, "");
    saveExamDraft.mockImplementation(savedAs);
  });
  afterEach(() => {
    cleanup();
    i18n.changeLanguage("en");
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("sits on the sky in focus at its route, through ExamSessionPage", () => {
    expect(shellRoute("exam-prep/:section/exam/:sessionId")).toEqual({
      element: "<Surface sky focus><ExamSessionPage /></Surface>",
      inGroup: false,
    });
  });

  it("does not open a training", async () => {
    resumeExamSession.mockResolvedValue({ data: { ...eeBody(), kind: "training" } });
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Cette épreuve est introuvable.");
  });

  it("renders the task and the writing area side by side", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    const heading = await taskHeading(1);
    expect(resumeExamSession).toHaveBeenCalledWith("91");
    expect(screen.getByRole("heading", { name: "TCF, Expression écrite" })).toBeInTheDocument();
    const task = screen.getByRole("region", { name: "Tâche 1" });
    expect(task).toContainElement(heading);
    expect(within(task).getByText(TASK_1.prompt_fr)).toBeInTheDocument();
    const textbox = screen.getByRole("textbox", { name: "Ton texte pour la tâche 1" });
    expect(task).not.toContainElement(textbox);
    // Two panes from md, stacked (task first) below.
    expect(task.parentElement.className).toContain("md:grid-cols-2");
    expect(task.parentElement.firstElementChild).toBe(task);
    // The steps, the current one marked, and the clock.
    const steps = screen.getByRole("navigation", { name: "Tâches" });
    expect(within(steps).getByRole("button", { name: "Tâche 1" })).toHaveAttribute("aria-current", "step");
    expect(within(steps).getByRole("button", { name: "Tâche 2" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("timer")).toHaveTextContent("60:00");
    expect(previous()).toBeDisabled();
    expect(next()).toBeEnabled();
    expect(finishButton()).toBeEnabled();
    expect(saveExamDraft).not.toHaveBeenCalled();
  });

  it("task 3 shows both documents", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    await taskHeading(1);
    await userEvent.click(screen.getByRole("button", { name: "Tâche 3" }));
    const heading = await taskHeading(3);
    expect(heading).toHaveFocus();
    const task = screen.getByRole("region", { name: "Tâche 3" });
    expect(within(task).getByRole("heading", { name: "Pour le télétravail" })).toBeInTheDocument();
    expect(within(task).getByText("Noé gagne une heure par jour sans transport.")).toBeInTheDocument();
    expect(within(task).getByRole("heading", { name: "Contre le télétravail" })).toBeInTheDocument();
    expect(within(task).getByText("Inès se sent seule loin de son équipe.")).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(previous()).toBeEnabled();
  });

  it("moving to the next task flushes the draft and keeps each text", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(next());
    await taskHeading(2);
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    expect(saveExamDraft).toHaveBeenCalledWith("91", { exerciseId: 301, text: "Bonjour Lina", seq: 1 });
    expect(screen.getByRole("textbox", { name: "Ton texte pour la tâche 2" })).toHaveValue("");
    typeIn("Il était une fois");
    await userEvent.click(previous());
    await taskHeading(1);
    expect(area()).toHaveValue("Bonjour Lina");
    expect(saveExamDraft).toHaveBeenLastCalledWith("91", { exerciseId: 302, text: "Il était une fois", seq: 2 });
    await userEvent.click(next());
    await taskHeading(2);
    expect(area()).toHaveValue("Il était une fois");
    // Nothing new to save.
    expect(saveExamDraft).toHaveBeenCalledTimes(2);
  });

  it("a step shows its mark once the minimum is reached", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    await taskHeading(1);
    typeIn(words(59));
    expect(screen.getByRole("button", { name: "Tâche 1" })).toBeInTheDocument();
    typeIn(words(60));
    const step = screen.getByRole("button", { name: "Tâche 1 minimum atteint" });
    expect(step.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button", { name: "Tâche 2" })).toBeInTheDocument();
  });

  it("pause saves the draft and hides the writing", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    await userEvent.click(pauseButton());
    expect(await screen.findByRole("heading", { name: "Épreuve en pause" })).toHaveFocus();
    expect(saveExamDraft).toHaveBeenCalledWith("91", { exerciseId: 301, text: "Chère Lina", seq: 1 });
    expect(saveExamDraft.mock.invocationCallOrder[0]).toBeLessThan(pauseExamSession.mock.invocationCallOrder[0]);
    expect(pauseExamSession).toHaveBeenCalledWith("91");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(TASK_1.prompt_fr)).toBeNull();
    expect(screen.queryByText("Chère Lina")).toBeNull();
    expect(within(pausePane()).getByText("Il reste 59:40.")).toBeInTheDocument();
    // The steps and the moves wait too.
    expect(screen.getByRole("button", { name: "Tâche 2" })).toBeDisabled();
    expect(next()).toBeDisabled();
  });

  it("a failing save then Pause: no pause, an alert, still running", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    await userEvent.click(pauseButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ton texte n'a pas pu être enregistré. Vérifie ta connexion, puis réessaie.",
    );
    expect(saveExamDraft).toHaveBeenCalled();
    expect(pauseExamSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Épreuve en pause" })).toBeNull();
    expect(area()).toHaveValue("Chère Lina");
    expect(area()).not.toHaveAttribute("readonly");
    expect(pauseButton()).toBeEnabled();
    expect(pauseButton()).toHaveFocus();
  });

  it("a pause with text the paused server refused still asks before leaving", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    // Paused from another tab meanwhile: the save is refused, the pause goes.
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(409, { code: "paused" })));
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    expect(pauseExamSession).toHaveBeenCalledTimes(1);
    await effectsRun();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("the text is read-only while the pause is on its way", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    let release;
    pauseExamSession.mockReturnValue(new Promise((r) => (release = r)));
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    expect(area()).not.toHaveAttribute("readonly");
    await userEvent.click(pauseButton());
    await waitFor(() => expect(pauseExamSession).toHaveBeenCalled());
    expect(area()).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "é" })).toBeDisabled();
    await act(async () => release({ data: pausedClock() }));
    await screen.findByRole("heading", { name: "Épreuve en pause" });
  });

  it("unpause restores the task and text", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    renderAt();
    await taskHeading(1);
    await userEvent.click(next());
    await taskHeading(2);
    typeIn("Le voyage à Lyon");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    await taskHeading(2);
    expect(area()).toHaveValue("Le voyage à Lyon");
    expect(area()).toHaveFocus();
    expect(area().selectionStart).toBe("Le voyage à Lyon".length);
    expect(area().selectionEnd).toBe("Le voyage à Lyon".length);
  });

  it("a save refused while paused is sent again after unpause", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    // Paused from another tab meanwhile: the save before the pause is refused.
    saveExamDraft.mockImplementationOnce(() => Promise.reject(httpError(409, { code: "paused" })));
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    await taskHeading(1);
    await waitFor(() => expect(saveExamDraft).toHaveBeenCalledTimes(2));
    expect(saveExamDraft.mock.invocationCallOrder[1]).toBeGreaterThan(unpauseExamSession.mock.invocationCallOrder[0]);
    expect(saveExamDraft).toHaveBeenLastCalledWith("91", { exerciseId: 301, text: "Chère Lina", seq: 2 });
  });

  it("finish warns about a task below its minimum", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour ma chère");
    await userEvent.click(finishButton());
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    expect(dialog).toHaveTextContent("Il te reste 60:00.");
    expect(dialog).toHaveTextContent("La tâche 1 a 3 mots, le minimum est 60.");
    expect(dialog).toHaveTextContent("La tâche 2 a 0 mot, le minimum est 120.");
    expect(dialog).toHaveTextContent("La tâche 3 a 0 mot, le minimum est 120.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continuer" }));
    expect(completeExamSession).not.toHaveBeenCalled();
    // "Quitter l'épreuve" asks the same.
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("La tâche 1 a 3 mots, le minimum est 60.");
  });

  it("finish flushes, completes and polls until graded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValueOnce({ data: eeBody() });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    await marking();
    expect(saveExamDraft).toHaveBeenCalledWith("91", { exerciseId: 301, text: "Bonjour Lina", seq: 1 });
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    expect(completeExamSession).toHaveBeenCalledWith("91");
    expect(saveExamDraft.mock.invocationCallOrder[0]).toBeLessThan(completeExamSession.mock.invocationCallOrder[0]);
    expect(screen.queryByRole("timer")).toBeNull();

    resumeExamSession.mockResolvedValueOnce({ data: { completed: true, result: writingResult("grading", "pending") } });
    resumeExamSession.mockResolvedValueOnce({ data: { completed: true, result: writingResult("done", "done") } });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Correction en cours…");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(resumeExamSession).toHaveBeenCalledTimes(3);
    expect(await screen.findByText("12 sur 20")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Tâche 2" })).toBeInTheDocument();
    // Graded: no more polling.
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(resumeExamSession).toHaveBeenCalledTimes(3);
    // The Back guard's entry goes with the test.
    expect(window.history.back).toHaveBeenCalledTimes(1);
  });

  it("a retry regrades the task and polls again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const failed = writingResult("failed", "failed");
    resumeExamSession.mockResolvedValueOnce({ data: { completed: true, result: failed } });
    regradeExamResponse.mockResolvedValue({ status: 202, data: {} });
    renderAt();
    const first = await screen.findByRole("region", { name: "Tâche 1" });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(resumeExamSession).toHaveBeenCalledTimes(1);
    resumeExamSession.mockResolvedValue({ data: { completed: true, result: writingResult("done", "done") } });
    await userEvent.click(within(first).getByRole("button", { name: "Réessayer" }));
    expect(regradeExamResponse).toHaveBeenCalledWith(1301);
    expect(within(first).getByText("Correction en cours…")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("12 sur 20")).toBeInTheDocument();
  });

  it("a refused retry says so and refreshes the result", async () => {
    const failed = writingResult("failed", "failed");
    resumeExamSession.mockResolvedValue({ data: { completed: true, result: failed } });
    regradeExamResponse.mockRejectedValue(httpError(500));
    renderAt();
    const first = await screen.findByRole("region", { name: "Tâche 1" });
    await userEvent.click(within(first).getByRole("button", { name: "Réessayer" }));
    expect(await within(first).findByRole("alert")).toHaveTextContent(
      "La nouvelle correction n'a pas pu être lancée. Réessaie.",
    );
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    expect(within(first).getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  it("polling stops when the page goes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: { completed: true, result: writingResult("grading", "pending") } });
    const view = renderAt();
    await marking();
    expect(completeExamSession).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
  });

  it("a failing save on Terminer shows the alert and does not complete", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Ton texte n'a pas pu être enregistré. Vérifie ta connexion, puis réessaie.",
    );
    expect(saveExamDraft).toHaveBeenCalled();
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Réessayer" })).toHaveFocus();
    expect(within(dialog).getByRole("button", { name: "Terminer quand même" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Terminer" })).toBeNull();
    // Still behind the (modal) dialog, the text all there.
    expect(screen.getByRole("textbox", { hidden: true })).toHaveValue("Bonjour Lina");
  });

  it("Réessayer after the save recovers completes", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("alert");
    saveExamDraft.mockImplementation(savedAs);
    await userEvent.click(within(dialog).getByRole("button", { name: "Réessayer" }));
    await marking();
    expect(saveExamDraft).toHaveBeenLastCalledWith("91", expect.objectContaining({ exerciseId: 301, text: "Bonjour Lina" }));
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("Terminer quand même completes with what the server has", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("alert");
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminer quand même" }));
    await marking();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("a hung save on Terminer shows the alert after 5 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt();
    await taskHeading(1);
    saveExamDraft.mockImplementation(() => new Promise(() => {}));
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminer" }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Terminer" })).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(within(dialog).getByRole("alert")).toBeInTheDocument();
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("time up with a failing save still completes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: eeBody({ ...clockKeys({ deadline_at: after(120), remaining_seconds: 120 }) }) });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await act(() => vi.advanceTimersByTimeAsync(121_000));
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    await marking();
    expect(screen.queryByText("Ton texte n'a pas pu être enregistré. Vérifie ta connexion, puis réessaie.")).toBeNull();
  });

  it("time up completes the test", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: eeBody({ ...clockKeys({ deadline_at: after(120), remaining_seconds: 120 }) }) });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    renderAt();
    await taskHeading(1);
    // The autosave hangs: finishing waits for it at most 5 s.
    saveExamDraft.mockImplementation(() => new Promise(() => {}));
    typeIn("Bonjour Lina");
    await act(() => vi.advanceTimersByTimeAsync(121_000));
    expect(saveExamDraft).toHaveBeenCalled();
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    await marking();
  });

  it("reload restores drafts", async () => {
    resumeExamSession.mockResolvedValue({
      data: eeBody({ drafts: { 301: { text: "Bonjour Lina", seq: 4 }, 302: { text: "Il était une fois", seq: 7 } } }),
    });
    renderAt();
    await taskHeading(1);
    expect(area()).toHaveValue("Bonjour Lina");
    expect(screen.getByRole("button", { name: "Tâche 1" })).toHaveAttribute("aria-current", "step");
    await userEvent.click(next());
    await taskHeading(2);
    expect(area()).toHaveValue("Il était une fois");
    expect(saveExamDraft).not.toHaveBeenCalled();
    typeIn("Il était une fois à Nantes");
    await userEvent.click(next());
    await taskHeading(3);
    // Above the highest resumed seq.
    expect(saveExamDraft).toHaveBeenCalledWith("91", { exerciseId: 302, text: "Il était une fois à Nantes", seq: 8 });
    expect(area()).toHaveValue("");
  });

  it("one-task test has no steps and no previous/next", async () => {
    resumeExamSession.mockResolvedValue({
      data: eeBody({ exercises: [TASK_2], ...clockKeys({ deadline_at: after(1200), remaining_seconds: 1200 }) }),
    });
    renderAt();
    await taskHeading(2);
    expect(screen.queryByRole("navigation", { name: "Tâches" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tâche suivante" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tâche précédente" })).toBeNull();
    expect(finishButton()).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("20:00");
  });

  it("untimed test shows time spent and never completes by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({
      data: eeBody({ ...clockKeys({ timed: false, deadline_at: null, remaining_seconds: null, elapsed_seconds: 30 }) }),
    });
    renderAt();
    await taskHeading(1);
    expect(screen.getByText("Temps passé")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("00:30");
    await act(() => vi.advanceTimersByTimeAsync(4000_000));
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(area()).toBeInTheDocument();
    // No time left to tell in the confirmation.
    typeIn(words(60));
    await userEvent.click(finishButton());
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Il te reste");
  });

  it("asks before a reload or a closed tab while running, not while paused", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    renderAt();
    await taskHeading(1);
    await effectsRun();
    const running = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(running);
    expect(running.defaultPrevented).toBe(true);
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await effectsRun();
    const paused = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(paused);
    expect(paused.defaultPrevented).toBe(false);
  });

  it("a retry shows the task being marked at once, before the server answers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const failed = writingResult("failed", "failed");
    resumeExamSession.mockResolvedValue({ data: { completed: true, result: failed } });
    let answer;
    regradeExamResponse.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderAt();
    const first = await screen.findByRole("region", { name: "Tâche 1" });
    await userEvent.click(within(first).getByRole("button", { name: "Réessayer" }));
    expect(regradeExamResponse).toHaveBeenCalledWith(1301);
    expect(within(first).queryByRole("button", { name: "Réessayer" })).toBeNull();
    expect(within(first).getByText("Correction en cours…")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tâche 1" })).toHaveFocus();
    // An answer read before the regrade is queued does not bring the failure back.
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(within(first).getByText("Correction en cours…")).toBeInTheDocument();
    await act(async () => answer({ status: 202, data: {} }));
    expect(within(first).getByText("Correction en cours…")).toBeInTheDocument();
    expect(within(first).queryByRole("button", { name: "Réessayer" })).toBeNull();
  });

  it("during Réessayer the failed choice stays, Réessayer off and focused, the alert up", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockResolvedValue({ data: writingResult("grading", "pending") });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("alert");
    let save;
    saveExamDraft.mockImplementation(
      (_session, body) =>
        new Promise((resolve) => {
          save = () => resolve({ data: { saved_seq: body.seq, stored: true } });
        }),
    );
    const retry = within(dialog).getByRole("button", { name: "Réessayer" });
    await userEvent.click(retry);
    expect(within(dialog).getByRole("button", { name: "Réessayer" })).toBe(retry);
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(retry).toHaveFocus();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Ton texte n'a pas pu être enregistré.");
    expect(within(dialog).getByRole("button", { name: "Terminer quand même" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Terminer" })).toBeNull();
    expect(completeExamSession).not.toHaveBeenCalled();
    await act(async () => save());
    await marking();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("a failed end with text not saved still asks before a reload", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockRejectedValue(httpError(500));
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("alert");
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminer quand même" }));
    expect(await screen.findByText("Le résultat n'a pas pu se charger. Réessaie.")).toBeInTheDocument();
    await effectsRun();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("a failed end with every text saved lets a reload go", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockRejectedValue(httpError(500));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    expect(await screen.findByText("Le résultat n'a pas pu se charger. Réessaie.")).toBeInTheDocument();
    await effectsRun();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("the save alert goes once a later automatic try saves the text", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(500)));
    renderAt();
    await taskHeading(1);
    typeIn("Chère Lina");
    await userEvent.click(pauseButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Ton texte n'a pas pu être enregistré.");
    saveExamDraft.mockImplementation(savedAs);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText("Enregistré")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("while the test ends, says the marking can take a minute", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockReturnValue(new Promise(() => {}));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour Lina");
    await userEvent.click(finishButton());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Terminer" }));
    const line = await screen.findByText("Correction en cours, cela peut prendre une minute.");
    expect(line).toHaveAttribute("role", "status");
    expect(screen.queryByText("Fin de l'épreuve, un instant.")).toBeNull();
  });

  it("says the marking can take a minute in English too", async () => {
    await i18n.changeLanguage("en");
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    completeExamSession.mockReturnValue(new Promise(() => {}));
    renderAt();
    await screen.findByRole("heading", { name: "Task 1" });
    typeIn("Hello");
    await userEvent.click(screen.getByRole("button", { name: "End the test" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "End" }));
    expect(await screen.findByText("Marking in progress, this can take a minute.")).toBeInTheDocument();
  });

  it.each([
    ["running", () => ({ ...eeBody(), section: "CE" })],
    ["completed", () => ({ completed: true, session_id: 91, result: { score: 7, max_score: 10, review: [], documents: [] } })],
  ])("a %s test of another section at a typed address cannot be found here", async (_, data) => {
    resumeExamSession.mockResolvedValue({ data: data() });
    renderAt();
    expect(await screen.findByText("Cette épreuve est introuvable.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull();
  });

  it("a draft refused as completed finishes the test", async () => {
    resumeExamSession.mockResolvedValueOnce({ data: eeBody() });
    resumeExamSession.mockResolvedValueOnce({ data: { completed: true, result: writingResult("done", "done") } });
    saveExamDraft.mockImplementation(() => Promise.reject(httpError(409, { code: "completed" })));
    completeExamSession.mockRejectedValue(httpError(400));
    renderAt();
    await taskHeading(1);
    typeIn("Bonjour");
    await userEvent.click(next());
    expect(await screen.findByText("12 sur 20")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });
});

describe("ExamSessionPage", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => {
    cleanup();
    i18n.changeLanguage("en");
    vi.clearAllMocks();
  });

  it("ExamSessionPage renders ExamWriting for EE and ExamMode for CE", async () => {
    resumeExamSession.mockResolvedValue({ data: eeBody() });
    renderAt("/exam-prep/EE/exam/91", <ExamSessionPage />);
    expect(await taskHeading(1)).toBeInTheDocument();
    cleanup();

    const ceExercise = {
      id: 11,
      title: "Le texte",
      section: "CE",
      cefr_level: "A1",
      instructions_fr: "Lis le texte.",
      content: { text_fr: "Camille écrit.", questions: [{ prompt: "Qui écrit ?", options: ["a", "b", "c", "d"] }] },
    };
    resumeExamSession.mockResolvedValue({
      data: {
        session_id: 92,
        section: "CE",
        kind: "exam_short",
        ...clockKeys({ deadline_at: after(120) }),
        position: 0,
        drawn: [{ exercise_id: 11, question_index: 0 }],
        exercises: [ceExercise],
        answers: {},
      },
    });
    renderAt("/exam-prep/CE/exam/92", <ExamSessionPage />);
    expect(await screen.findByText("Question 1 sur 1")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
