import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { keyPaths } from "../../test/localeKeys";
import { shellRoute } from "../../test/routeTable";

vi.mock("../../api/examPrep", () => ({
  resumeExamSession: vi.fn(),
  submitExamResponse: vi.fn(),
  completeExamSession: vi.fn(),
  pauseExamSession: vi.fn(),
  unpauseExamSession: vi.fn(),
}));

import {
  completeExamSession,
  pauseExamSession,
  resumeExamSession,
  submitExamResponse,
  unpauseExamSession,
} from "../../api/examPrep";
import ExamMode from "../ExamMode";
import { effectsRun } from "../../test/effectsRun";

const SERVER_NOW = "2026-12-20T10:00:00.000Z";
const after = (seconds) => new Date(Date.parse(SERVER_NOW) + seconds * 1000).toISOString();
const OPTIONS = ["un", "deux", "trois", "quatre"];

const ceExercise = (id, count) => ({
  id,
  title: `Le texte ${id}`,
  section: "CE",
  cefr_level: "A1",
  instructions_fr: "Lis le texte et réponds aux questions.",
  content: {
    text_fr: `Camille écrit le texte ${id}.`,
    questions: Array.from({ length: count }, (_, i) => ({ prompt: `Que dit le texte ${id}, point ${i} ?`, options: OPTIONS })),
  },
});
const drawnOf = (exercises) =>
  exercises.flatMap((ex) => ex.content.questions.map((_, i) => ({ exercise_id: ex.id, question_index: i })));

// Ten reading questions in three texts (3, 3, 4).
const CE_EXERCISES = [ceExercise(11, 3), ceExercise(12, 3), ceExercise(13, 4)];
const ceBody = (extra = {}) => ({
  session_id: 91,
  section: "CE",
  kind: "exam_short",
  deadline_at: after(120),
  server_now: SERVER_NOW,
  position: 4,
  drawn: drawnOf(CE_EXERCISES),
  exercises: CE_EXERCISES,
  answers: {},
  ...extra,
});

const CO_EXERCISE = {
  id: 701,
  title: "À la gare",
  section: "CO",
  cefr_level: "A2",
  instructions_fr: "Écoute le document et réponds aux questions.",
  content: {
    audio_url: "http://testserver/media/audio/co-701.mp3",
    questions: [
      { prompt: "Où va le train ?", options: ["Lyon", "Paris", "Nice", "Lille"] },
      { prompt: "De quel quai part-il ?", options: ["un", "deux", "trois", "quatre"] },
      { prompt: "À quelle heure ?", options: ["huit", "neuf", "dix", "onze"] },
    ],
  },
};
const coBody = (extra = {}) => ({
  session_id: 92,
  section: "CO",
  kind: "exam_short",
  deadline_at: after(180),
  server_now: SERVER_NOW,
  position: 0,
  drawn: drawnOf([CO_EXERCISE]),
  exercises: [CO_EXERCISE],
  answers: {},
  ...extra,
});

const RESULT = {
  score: 7,
  max_score: 10,
  percentage: 70.0,
  cefr_estimate: "B1",
  time_used_seconds: 600,
  xp_earned: 20,
  review: [],
  documents: [],
};

// The clock keys of a pause or unpause reply (and of every body).
const pausedClock = (extra = {}) => ({
  timed: true,
  paused: true,
  paused_at: after(25),
  deadline_at: after(120),
  started_at: after(-600),
  server_now: after(25),
  pause_count: 0,
  remaining_seconds: 95,
  elapsed_seconds: 625,
  ...extra,
});
const runningClock = (extra = {}) => ({
  timed: true,
  paused: false,
  paused_at: null,
  deadline_at: after(200),
  started_at: after(-600),
  server_now: after(105),
  pause_count: 1,
  remaining_seconds: 95,
  elapsed_seconds: 625,
  ...extra,
});

const httpError = (status, data = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    name: "AxiosError",
    response: { status, data },
  });

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// Playback really begins (jsdom keeps every element paused).
function started(audio) {
  Object.defineProperty(audio, "paused", { configurable: true, value: false });
  fireEvent.playing(audio);
}

function renderAt(path = "/exam-prep/CE/exam/91") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/exam-prep/:section/exam/:sessionId" element={<ExamMode />} />
      </Routes>
    </MemoryRouter>,
  );
}

const validate = () => screen.getByRole("button", { name: "Valider et continuer" });
// The frame's Pause (a recording has its own, named for the recording).
const pauseButton = () => screen.getByRole("button", { name: "Mettre l'épreuve en pause" });
const pausePane = () => screen.getByRole("region", { name: "Épreuve en pause" });

describe("ExamMode", () => {
  beforeEach(() => {
    i18n.changeLanguage("fr");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    // jsdom's history is shared by the tests: a real Back from one test
    // would reach the next one's page.
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    window.history.replaceState(null, "");
    sessionStorage.clear();
  });
  afterEach(() => {
    // Unmount (which pauses the sound) while the media stand-ins are in place.
    cleanup();
    i18n.changeLanguage("en");
    vi.useRealTimers();
    vi.restoreAllMocks();
    // Reset, not clear: a reply queued with Once and not used would reach the next test.
    vi.resetAllMocks();
  });

  it("sits on the sky in focus at its route, through ExamSessionPage", () => {
    expect(shellRoute("exam-prep/:section/exam/:sessionId")).toEqual({
      element: "<Surface sky focus><ExamSessionPage /></Surface>",
      inGroup: false,
    });
  });

  it("has the same page, audio and review keys in both languages", () => {
    expect(keyPaths(fr.examMode)).toEqual(keyPaths(en.examMode));
  });

  it("resumes at the saved position with the server's remaining time", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    renderAt();
    expect(await screen.findByText("Question 5 sur 10")).toBeInTheDocument();
    expect(resumeExamSession).toHaveBeenCalledWith("91");
    expect(screen.getByRole("timer")).toHaveTextContent("02:00");
    // The text on the left, the question and its four answers on the right.
    expect(screen.getByRole("region", { name: "Document" })).toHaveTextContent("Camille écrit le texte 12.");
    const group = screen.getByRole("radiogroup", { name: "Que dit le texte 12, point 1 ?" });
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(validate()).toBeDisabled();
  });

  it("sends one answer when Valider is pressed twice", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    const sent = deferred();
    submitExamResponse.mockReturnValue(sent.promise);
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(screen.getByRole("radio", { name: /deux/ }));
    await userEvent.dblClick(validate());
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    expect(submitExamResponse).toHaveBeenCalledWith("91", 12, 1, "deux");
    expect(validate()).toBeDisabled();
    await act(async () => sent.resolve({ data: { position: 5 } }));
    expect(await screen.findByText("Question 6 sur 10")).toBeInTheDocument();
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
  });

  it("keyboard A to D picks and Enter validates", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    submitExamResponse.mockResolvedValue({ data: { position: 5 } });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("c");
    expect(screen.getByRole("radio", { name: /trois/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{Enter}");
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    expect(submitExamResponse).toHaveBeenCalledWith("91", 12, 1, "trois");
    expect(await screen.findByText("Question 6 sur 10")).toBeInTheDocument();
    // A new screen starts with nothing chosen: Enter alone sends nothing.
    await userEvent.keyboard("{Enter}");
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
  });

  it("CO shows all questions of a shared recording before play and plays it once", async () => {
    resumeExamSession.mockResolvedValue({ data: coBody() });
    submitExamResponse
      .mockResolvedValueOnce({ data: { position: 1 } })
      .mockResolvedValueOnce({ data: { position: 2 } })
      .mockResolvedValueOnce({ data: { position: 3 } });
    completeExamSession.mockResolvedValue({ data: RESULT });
    const { container } = renderAt("/exam-prep/CO/exam/92");
    expect(await screen.findByText("Question 1 sur 3")).toBeInTheDocument();
    expect(screen.getByText("TCF, Compréhension orale")).toBeInTheDocument();
    const groups = screen.getAllByRole("radiogroup");
    expect(groups).toHaveLength(3);
    groups.forEach((g) => expect(within(g).getAllByRole("radio")).toHaveLength(4));
    expect(screen.getByRole("radiogroup", { name: "De quel quai part-il ?" })).toBeInTheDocument();

    const play = screen.getByRole("button", { name: "Écouter le document" });
    await userEvent.click(play);
    const audio = container.ownerDocument.querySelector("audio");
    started(audio);
    fireEvent.ended(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(play).toHaveAttribute("aria-disabled", "true");
    // The play is remembered for this session, so a reload cannot replay it.
    expect(sessionStorage.getItem("exam_played_92_701")).toBe("1");

    // A to D on the page pick nowhere on a screen of several questions.
    await userEvent.keyboard("a");
    screen.getAllByRole("radio").forEach((r) => expect(r).toHaveAttribute("aria-checked", "false"));

    await userEvent.click(within(groups[0]).getByRole("radio", { name: /Lyon/ }));
    await userEvent.click(within(groups[1]).getByRole("radio", { name: /trois/ }));
    expect(validate()).toBeDisabled();
    await userEvent.click(within(groups[2]).getByRole("radio", { name: /dix/ }));
    await userEvent.click(validate());
    await waitFor(() => expect(completeExamSession).toHaveBeenCalledTimes(1));
    expect(submitExamResponse.mock.calls).toEqual([
      ["92", 701, 0, "Lyon"],
      ["92", 701, 1, "trois"],
      ["92", 701, 2, "dix"],
    ]);
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
  });

  it("a resume inside a recording's questions locks the answered ones and sends only the rest", async () => {
    sessionStorage.setItem("exam_played_92_701", "1");
    resumeExamSession.mockResolvedValue({ data: coBody({ position: 1, answers: { "701:0": "Paris" } }) });
    submitExamResponse
      .mockResolvedValueOnce({ data: { position: 2 } })
      .mockResolvedValueOnce({ data: { position: 3 } });
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt("/exam-prep/CO/exam/92");
    // The counter shows the screen's first question.
    expect(await screen.findByText("Question 1 sur 3")).toBeInTheDocument();
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    const groups = screen.getAllByRole("radiogroup");
    const first = within(groups[0]).getAllByRole("radio");
    first.forEach((r) => expect(r).toBeDisabled());
    expect(within(groups[0]).getByRole("radio", { name: /Paris/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(within(groups[1]).getByRole("radio", { name: /un/ }));
    await userEvent.click(within(groups[2]).getByRole("radio", { name: /onze/ }));
    await userEvent.click(validate());
    await waitFor(() => expect(completeExamSession).toHaveBeenCalledTimes(1));
    expect(submitExamResponse.mock.calls).toEqual([
      ["92", 701, 1, "un"],
      ["92", 701, 2, "onze"],
    ]);
  });

  it("says the recording is unavailable when its clip is gone, and the questions still take answers", async () => {
    const pruned = { ...CO_EXERCISE, content: { ...CO_EXERCISE.content, audio_url: "" } };
    resumeExamSession.mockResolvedValue({ data: coBody({ exercises: [pruned] }) });
    renderAt("/exam-prep/CO/exam/92");
    expect(
      await screen.findByText("Le son de ce document n'est pas disponible. Tu peux quand même répondre."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("radio", { name: /Nice/ })[0]);
    expect(screen.getAllByRole("radio", { name: /Nice/ })[0]).toHaveAttribute("aria-checked", "true");
  });

  it("time up completes the test and shows the review", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(121_000);
    });
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    expect(completeExamSession).toHaveBeenCalledWith("91");
    expect(screen.queryByRole("timer")).toBeNull();
    // The Back guard's entry goes with the test, so Back now leaves at once.
    expect(window.history.back).toHaveBeenCalledTimes(1);
  });

  it("completes after the last question is validated", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody({ position: 9 }) });
    submitExamResponse.mockResolvedValue({ data: { position: 10 } });
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    expect(await screen.findByText("Question 10 sur 10")).toBeInTheDocument();
    await userEvent.keyboard("a{Enter}");
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("completes when the server says the deadline has passed", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    submitExamResponse.mockRejectedValue(httpError(409, { code: "deadline_passed" }));
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("on behind_position resumes once, then shows an error rather than loop", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    submitExamResponse.mockRejectedValue(httpError(409, { code: "behind_position" }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    await waitFor(() => expect(resumeExamSession).toHaveBeenCalledTimes(2));
    // Rebuilt from the server: nothing chosen again.
    await waitFor(() => expect(screen.getByRole("radio", { name: /deux/ })).toHaveAttribute("aria-checked", "false"));
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cette question n'a pas pu être enregistrée. Réessaie pour reprendre l'épreuve là où elle en est.",
    );
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    expect(submitExamResponse).toHaveBeenCalledTimes(2);
  });

  it("when stuck, Réessayer resumes the test from the server", async () => {
    resumeExamSession
      .mockResolvedValueOnce({ data: ceBody() })
      .mockResolvedValueOnce({ data: ceBody() })
      .mockResolvedValueOnce({ data: ceBody({ position: 5, answers: { "12:1": "deux" } }) });
    submitExamResponse.mockRejectedValue(httpError(409, { code: "behind_position" }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    await waitFor(() => expect(resumeExamSession).toHaveBeenCalledTimes(2));
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Question 6 sur 10")).toBeInTheDocument();
    expect(resumeExamSession).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("a deadline_passed answer after the time-up review leaves the review in place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    const sent = deferred();
    submitExamResponse.mockReturnValue(sent.promise);
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(121_000);
    });
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    await act(async () => {
      sent.resolve(Promise.reject(httpError(409, { code: "deadline_passed" })));
    });
    expect(screen.getByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(screen.queryByText("Fin de l'épreuve, un instant.")).toBeNull();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
  });

  it("Back, then Terminer, completes once and shows the review", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await effectsRun();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    const dialog = await screen.findByRole("dialog", { name: "Terminer maintenant ?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminer" }));
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    expect(completeExamSession).toHaveBeenCalledWith("91");
  });

  it("a new screen focuses its heading without scrolling, and a new text starts at the top", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    submitExamResponse
      .mockResolvedValueOnce({ data: { position: 5 } })
      .mockResolvedValueOnce({ data: { position: 6 } });
    renderAt();
    const heading = await screen.findByRole("heading", { name: "Question 5" });
    // The heading is in the page a moment before the effect that focuses it.
    await waitFor(() => expect(heading).toHaveFocus());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(focus.mock.contexts.at(-1)).toBe(heading);

    const pane = screen.getByRole("region", { name: "TCF, Compréhension écrite" });
    pane.scrollTop = 300;
    // The next question of the same text keeps the place in it.
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByRole("heading", { name: "Question 6" })).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(pane.scrollTop).toBe(300);
    // A new text starts from its top.
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByRole("heading", { name: "Question 7" })).toHaveFocus();
    expect(screen.getByRole("region", { name: "Document" })).toHaveTextContent("Camille écrit le texte 13.");
    expect(pane.scrollTop).toBe(0);
  });

  it("keeps the choice and offers to try again when an answer cannot be sent", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    submitExamResponse
      .mockRejectedValueOnce(Object.assign(new Error("Network Error"), { name: "AxiosError" }))
      .mockResolvedValueOnce({ data: { position: 5 } });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("d{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ta réponse n'a pas pu être envoyée. Réessaie.");
    expect(screen.getByRole("radio", { name: /quatre/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(validate());
    expect(await screen.findByText("Question 6 sur 10")).toBeInTheDocument();
  });

  it("falls back to resume when Complete says the test is already closed", async () => {
    resumeExamSession
      .mockResolvedValueOnce({ data: ceBody() })
      .mockResolvedValueOnce({ data: { completed: true, session_id: 91, result: RESULT } });
    completeExamSession.mockRejectedValue(httpError(400, { detail: "Session already completed." }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    await userEvent.click(screen.getByRole("button", { name: "Terminer" }));
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(1);
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
  });

  it("shows the review of a completed test without calling Complete", async () => {
    resumeExamSession.mockResolvedValue({ data: { completed: true, session_id: 91, result: RESULT } });
    renderAt();
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Retour à la préparation" })).toHaveAttribute("href", "/exam-prep/CE");
  });

  it("browser Back asks before leaving, and Continuer keeps the guard", async () => {
    const push = vi.spyOn(window.history, "pushState");
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    expect(push).toHaveBeenCalledTimes(1);
    await effectsRun();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    const dialog = await screen.findByRole("dialog", { name: "Terminer maintenant ?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Continuer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(push).toHaveBeenCalledTimes(2);
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("asks the browser to confirm a reload or a closed tab while the test runs", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await effectsRun();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("pause hides the content and shows the pause pane", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    const heading = await screen.findByRole("heading", { name: "Épreuve en pause" });
    expect(pauseExamSession).toHaveBeenCalledWith("91");
    expect(heading).toHaveFocus();
    // Removed, not covered: no question, no answers, no document.
    expect(screen.queryByText("Que dit le texte 12, point 1 ?")).toBeNull();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Document" })).toBeNull();
    expect(screen.queryByText("Camille écrit le texte 12.")).toBeNull();
    expect(within(pausePane()).getByText("Il reste 01:35.")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("01:35");
    expect(within(pausePane()).getByText("Épreuve en pause", { selector: "[aria-live]" })).toBeInTheDocument();
    expect(validate()).toBeDisabled();
  });

  it("answer keys do nothing while paused", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await userEvent.keyboard("b{Enter}");
    expect(submitExamResponse).not.toHaveBeenCalled();
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    await screen.findByText("Que dit le texte 12, point 1 ?");
    screen.getAllByRole("radio").forEach((r) => expect(r).toHaveAttribute("aria-checked", "false"));
    expect(submitExamResponse).not.toHaveBeenCalled();
  });

  it("unpause shows the same question again, with the time left before the pause", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(screen.getByRole("radio", { name: /deux/ }));
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    expect(await screen.findByText("Que dit le texte 12, point 1 ?")).toBeInTheDocument();
    expect(unpauseExamSession).toHaveBeenCalledWith("91");
    expect(screen.getByText("Question 5 sur 10")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /deux/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("timer")).toHaveTextContent("01:35");
    expect(screen.queryByRole("heading", { name: "Épreuve en pause" })).toBeNull();
    // Focus goes back to the frame's Pause button.
    expect(pauseButton()).toHaveFocus();
  });

  it("keeps the test running and says so when a pause cannot be sent", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockRejectedValue(Object.assign(new Error("Network Error"), { name: "AxiosError" }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("La pause n'a pas pu être enregistrée. Réessaie.");
    expect(screen.getByText("Que dit le texte 12, point 1 ?")).toBeInTheDocument();
    expect(pauseButton()).toBeEnabled();
    expect(pauseButton()).toHaveFocus();
  });

  it("keeps the pause and says so when resuming cannot be sent, then Reprendre works again", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession
      .mockRejectedValueOnce(Object.assign(new Error("Network Error"), { name: "AxiosError" }))
      .mockResolvedValueOnce({ data: runningClock() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La reprise n'a pas pu être enregistrée. Réessaie.");
    expect(pausePane()).toBeInTheDocument();
    expect(screen.queryByText("Que dit le texte 12, point 1 ?")).toBeNull();
    const resume = within(pausePane()).getByRole("button", { name: "Reprendre" });
    expect(resume).not.toHaveAttribute("aria-disabled");
    await userEvent.click(resume);
    expect(await screen.findByText("Que dit le texte 12, point 1 ?")).toBeInTheDocument();
    expect(unpauseExamSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("turns Pause off while an answer is being sent", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    const sent = deferred();
    submitExamResponse.mockReturnValue(sent.promise);
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    expect(pauseButton()).toBeDisabled();
    await userEvent.click(pauseButton());
    expect(pauseExamSession).not.toHaveBeenCalled();
    await act(async () => sent.resolve({ data: { position: 5 } }));
    expect(await screen.findByText("Question 6 sur 10")).toBeInTheDocument();
    expect(pauseButton()).toBeEnabled();
  });

  it("keeps the place in the text across a pause", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    const pane = screen.getByRole("region", { name: "TCF, Compréhension écrite" });
    // The new text starts from its top in an effect of its own.
    await effectsRun();
    pane.scrollTop = 420;
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    // The short pause pane leaves nothing to scroll.
    pane.scrollTop = 0;
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    await screen.findByText("Que dit le texte 12, point 1 ?");
    expect(pane.scrollTop).toBe(420);
  });

  it("lets a reload or a closed tab go without asking while paused", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody(pausedClock()) });
    renderAt();
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await effectsRun();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("a pause after the deadline shows the result", async () => {
    resumeExamSession
      .mockResolvedValueOnce({ data: ceBody() })
      .mockResolvedValueOnce({ data: { completed: true, session_id: 91, result: RESULT } });
    pauseExamSession.mockRejectedValue(httpError(409, { code: "deadline_passed" }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
  });

  it("quit works from the pause screen", async () => {
    resumeExamSession.mockResolvedValue({ data: ceBody() });
    pauseExamSession.mockResolvedValue({ data: pausedClock() });
    completeExamSession.mockResolvedValue({ data: RESULT });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.click(pauseButton());
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    const dialog = await screen.findByRole("dialog", { name: "Terminer maintenant ?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminer" }));
    expect(await screen.findByText("Score : 7 sur 10")).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledWith("91");
  });

  it("paused body on load opens on the pause pane and never times out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({ data: ceBody(pausedClock()) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Épreuve en pause" })).toHaveFocus();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(within(pausePane()).getByText("Il reste 01:35.")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300_000);
    });
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(screen.getByRole("timer")).toHaveTextContent("01:35");
  });

  it("untimed test shows time spent and never completes by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    resumeExamSession.mockResolvedValue({
      data: ceBody({ timed: false, paused: false, deadline_at: null, elapsed_seconds: 30, remaining_seconds: null }),
    });
    renderAt();
    await screen.findByText("Question 5 sur 10");
    expect(screen.getByText("Temps passé")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("00:30");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("10:30");
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(screen.getByText("Que dit le texte 12, point 1 ?")).toBeInTheDocument();
  });

  it("an untimed test's pause screen shows the time spent", async () => {
    resumeExamSession.mockResolvedValue({
      data: ceBody(pausedClock({ timed: false, deadline_at: null, remaining_seconds: null, elapsed_seconds: 754 })),
    });
    renderAt();
    await screen.findByRole("heading", { name: "Épreuve en pause" });
    expect(within(pausePane()).getByText("Temps passé : 12:34.")).toBeInTheDocument();
  });

  it("respond 409 paused shows the pause screen", async () => {
    resumeExamSession
      .mockResolvedValueOnce({ data: ceBody() })
      .mockResolvedValueOnce({ data: ceBody(pausedClock()) });
    submitExamResponse.mockRejectedValue(httpError(409, { code: "paused" }));
    renderAt();
    await screen.findByText("Question 5 sur 10");
    await userEvent.keyboard("b{Enter}");
    expect(await screen.findByRole("heading", { name: "Épreuve en pause" })).toBeInTheDocument();
    expect(resumeExamSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("listening: a recording paused by the timer resumes from its point", async () => {
    resumeExamSession.mockResolvedValue({ data: coBody() });
    const paused = deferred();
    pauseExamSession.mockReturnValue(paused.promise);
    unpauseExamSession.mockResolvedValue({ data: runningClock() });
    const { container } = renderAt("/exam-prep/CO/exam/92");
    await screen.findByText("Question 1 sur 3");
    await userEvent.click(screen.getByRole("button", { name: "Écouter le document" }));
    let audio = container.ownerDocument.querySelector("audio");
    started(audio);
    Object.defineProperty(audio, "duration", { configurable: true, value: 48 });
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 12 });
    fireEvent.timeUpdate(audio);
    await userEvent.click(pauseButton());
    // While the pause is on its way, the recording is held.
    expect(screen.getByText("En pause", { selector: "[aria-live]" })).toBeInTheDocument();
    await act(async () => paused.resolve({ data: pausedClock({ server_now: after(25) }) }));
    expect(screen.queryByRole("button", { name: "Reprendre l'écoute" })).toBeNull();
    expect(container.ownerDocument.querySelector("audio")).toBeNull();
    await userEvent.click(within(pausePane()).getByRole("button", { name: "Reprendre" }));
    // Back, paused at its point: the learner restarts it by hand.
    const resume = await screen.findByRole("button", { name: "Reprendre l'écoute" });
    audio = container.ownerDocument.querySelector("audio");
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 0 });
    await userEvent.click(resume);
    expect(audio.currentTime).toBe(12);
  });

  it("says when the test cannot be found", async () => {
    resumeExamSession.mockRejectedValue(httpError(404, { detail: "Not found." }));
    renderAt();
    expect(await screen.findByText("Cette épreuve est introuvable.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour à la préparation" })).toHaveAttribute("href", "/exam-prep/CE");
  });

  it.each([
    ["running", { session_id: 91, section: "EE", kind: "exam_full", exercises: [], drawn: [], drafts: {} }],
    ["completed", { completed: true, session_id: 91, result: { section: "EE", status: "done", tasks: [] } }],
  ])("a %s writing test at a typed address cannot be found here", async (_, data) => {
    resumeExamSession.mockResolvedValue({ data });
    renderAt();
    expect(await screen.findByText("Cette épreuve est introuvable.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull();
  });
});
