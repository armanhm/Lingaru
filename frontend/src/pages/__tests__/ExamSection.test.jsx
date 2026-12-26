import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getExamExercises: vi.fn(), startExamSession: vi.fn(), startExamTraining: vi.fn() }));
vi.mock("../../api/examPrep", () => ({
  getExamExercises: api.getExamExercises,
  startExamSession: api.startExamSession,
  startExamTraining: api.startExamTraining,
}));

import ExamSection from "../ExamSection";

const exercise = (id, extra) => ({
  id,
  title: `Exercice ${id}`,
  section: "CE",
  cefr_level: "B1",
  time_limit_seconds: 300,
  question_count: 3,
  ...extra,
});
const EXERCISES = [exercise(1), exercise(2, { question_count: 1, time_limit_seconds: 0 })];
const SESSION = { session_id: 41, section: "CE", cefr_level: "B1", mode: "practice", time_limit_seconds: 0, exercises: [] };

function Probe() {
  const location = useLocation();
  return <p data-testid="probe">{location.pathname + location.search}</p>;
}

function StepBack() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Step back
    </button>
  );
}

const renderPage = (url = "/exam-prep/CE") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/exam-prep" element={<p>Exam prep hub</p>} />
        <Route path="/exam-prep/:section" element={<ExamSection />} />
        <Route path="/exam-prep/:section/:sessionId" element={<p>Exam exercise</p>} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  );

const probe = () => screen.getByTestId("probe").textContent;
const startButton = () => screen.findByRole("button", { name: en.examPrep.section.start_other.replace("{{count}}", "2") });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  api.getExamExercises.mockResolvedValue({ data: structuredClone(EXERCISES) });
  api.startExamSession.mockResolvedValue({ data: structuredClone(SESSION) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("ExamSection", () => {
  it("is a library on the sky", () => {
    expect(shellRoute("exam-prep/:section")).toEqual({
      element: "<Surface sky><ExamSection /></Surface>",
      inGroup: false,
    });
  });

  it("names the section, its skill and leads back to Exam prep", async () => {
    renderPage();
    const title = screen.getByRole("heading", { level: 1, name: "Compréhension écrite" });
    expect(within(title).getByText("Compréhension écrite")).toHaveAttribute("lang", "fr");
    expect(screen.getByText(en.examPrep.sections.CE.line)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.examPrep.section.back })).toHaveAttribute("href", "/exam-prep");
    await screen.findByRole("list", { name: en.examPrep.section.exercises });
  });

  it("chooses the level with chips, A1 first; the level is kept in the address", async () => {
    renderPage();
    const group = screen.getByRole("group", { name: en.examPrep.section.level });
    const chips = within(group).getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["A1", "A2", "B1", "B2", "C1", "C2"]);
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(api.getExamExercises).toHaveBeenCalledWith("CE", "A1"));

    await userEvent.click(chips[2]);
    await waitFor(() => expect(api.getExamExercises).toHaveBeenLastCalledWith("CE", "B1"));
    expect(probe()).toBe("/exam-prep/CE?level=B1");
    expect(within(group).getByRole("button", { name: "B1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("a level in the address is chosen from the start", async () => {
    renderPage("/exam-prep/CE?level=B2");
    const group = screen.getByRole("group", { name: en.examPrep.section.level });
    expect(within(group).getByRole("button", { name: "B2" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(api.getExamExercises).toHaveBeenCalledWith("CE", "B2"));
  });

  it("choosing a level replaces the address, so Back does not step through the levels", async () => {
    render(
      <MemoryRouter initialEntries={["/exam-prep", "/exam-prep/CE"]} initialIndex={1}>
        <Routes>
          <Route path="/exam-prep" element={<p>Exam prep hub</p>} />
          <Route path="/exam-prep/:section" element={<ExamSection />} />
        </Routes>
        <Probe />
        <StepBack />
      </MemoryRouter>,
    );
    const group = screen.getByRole("group", { name: en.examPrep.section.level });
    await userEvent.click(within(group).getByRole("button", { name: "C1" }));
    expect(probe()).toBe("/exam-prep/CE?level=C1");
    // One step back leaves the section: the level did not push an entry.
    await userEvent.click(screen.getByRole("button", { name: "Step back" }));
    expect(probe()).toBe("/exam-prep");
  });

  it("lists the exercises with their questions and time", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.examPrep.section.exercises });
    expect(list.tagName).toBe("OL");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Exercice 1")).toHaveAttribute("lang", "fr");
    expect(within(rows[0]).getByText("3 questions · about 5 min")).toBeInTheDocument();
    // No time limit: only the questions.
    expect(within(rows[1]).getByText("1 question")).toBeInTheDocument();
    expect(rows[0]).toHaveClass("glass");
  });

  it("writing and speaking: says how many a session takes, and which are next", async () => {
    const text = { section: "EO", question_count: 0, time_limit_seconds: 90 };
    api.getExamExercises.mockResolvedValue({
      data: [
        exercise(1, { ...text, in_next_session: false }),
        exercise(2, { ...text, in_next_session: true }),
        exercise(3, { ...text, in_next_session: true }),
      ],
    });
    renderPage("/exam-prep/EO?level=B1");
    // The count of Start is the session's, not the list's.
    expect(await startButton()).toBeInTheDocument();
    expect(screen.getByText("2 exercises per session. Those you have not done come first.")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: en.examPrep.section.exercises })).getAllByRole("listitem");
    // A text has no questions to count.
    expect(rows.map((row) => row.querySelector(".text-small").textContent)).toEqual([
      "about 2 min",
      "about 2 min · next session",
      "about 2 min · next session",
    ]);
  });

  it("a session that takes every exercise says nothing about which", async () => {
    api.getExamExercises.mockResolvedValue({ data: EXERCISES.map((ex) => ({ ...ex, in_next_session: true })) });
    renderPage();
    expect(await startButton()).toBeInTheDocument();
    expect(screen.queryByText(/per session/)).not.toBeInTheDocument();
    expect(screen.queryByText(/next session/)).not.toBeInTheDocument();
  });

  it("Start stores the session and goes to it", async () => {
    renderPage("/exam-prep/CE?level=B1");
    await userEvent.click(await startButton());
    expect(api.startExamSession).toHaveBeenCalledWith("CE", "B1", "practice");
    await waitFor(() => expect(probe()).toBe("/exam-prep/CE/41"));
    expect(JSON.parse(sessionStorage.getItem("exam_session_41"))).toEqual(SESSION);
  });

  it("Start pressed twice starts one session; while starting it keeps focus", async () => {
    const start = deferred();
    api.startExamSession.mockReturnValue(start.promise);
    renderPage("/exam-prep/CE?level=B1");
    const button = await startButton();
    await userEvent.click(button);
    await userEvent.click(button);
    expect(api.startExamSession).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    expect(button).toHaveAccessibleName(en.examPrep.section.starting);
    expect(button).toHaveFocus();
    await act(async () => start.resolve({ data: structuredClone(SESSION) }));
  });

  it("while starting, the level stays as it is: the session is the level shown", async () => {
    const start = deferred();
    api.startExamSession.mockReturnValue(start.promise);
    renderPage("/exam-prep/CE?level=B1");
    await userEvent.click(await startButton());
    const group = screen.getByRole("group", { name: en.examPrep.section.level });
    await userEvent.click(within(group).getByRole("button", { name: "B2" }));
    expect(within(group).getByRole("button", { name: "B1" })).toHaveAttribute("aria-pressed", "true");
    expect(probe()).toBe("/exam-prep/CE?level=B1");
    expect(api.getExamExercises).toHaveBeenCalledTimes(1);
    await act(async () => start.resolve({ data: structuredClone(SESSION) }));
    expect(probe()).toBe("/exam-prep/CE/41");
  });

  it("a start that fails says why, on glass, and Start works again", async () => {
    api.startExamSession.mockRejectedValueOnce({ response: { data: { detail: "SERVER-DETAIL" } } });
    renderPage("/exam-prep/CE?level=B1");
    await userEvent.click(await startButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("SERVER-DETAIL");
    expect(alert.closest(".glass")).not.toBeNull();
    const button = await startButton();
    expect(button).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button);
    await waitFor(() => expect(probe()).toBe("/exam-prep/CE/41"));
    expect(api.startExamSession).toHaveBeenCalledTimes(2);
  });

  it("a start that fails with no reason from the server says so in its own words", async () => {
    api.startExamSession.mockRejectedValueOnce(new Error("network"));
    renderPage("/exam-prep/CE?level=B1");
    await userEvent.click(await startButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examPrep.section.startError);
  });

  it("leaving while starting goes nowhere", async () => {
    const start = deferred();
    api.startExamSession.mockReturnValue(start.promise);
    renderPage("/exam-prep/CE?level=B1");
    await userEvent.click(await startButton());
    await userEvent.click(screen.getByRole("link", { name: en.examPrep.section.back }));
    expect(probe()).toBe("/exam-prep");
    await act(async () => start.resolve({ data: structuredClone(SESSION) }));
    expect(probe()).toBe("/exam-prep");
    expect(sessionStorage.getItem("exam_session_41")).toBeNull();
  });

  it("no exercises at a level says so", async () => {
    api.getExamExercises.mockResolvedValue({ data: [] });
    renderPage("/exam-prep/CE?level=C2");
    expect(await screen.findByText(en.examPrep.section.empty.replace("{{level}}", "C2"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start/i })).not.toBeInTheDocument();
  });

  it("exercises that cannot load show an error with Retry", async () => {
    api.getExamExercises.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examPrep.section.error);
    await userEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("list", { name: en.examPrep.section.exercises })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("in training, says so and starts a training at the level", async () => {
    api.startExamTraining.mockResolvedValue({ data: { ...SESSION, kind: "training" } });
    render(
      <MemoryRouter initialEntries={["/exam-prep/CE/training?level=B1"]}>
        <Routes>
          <Route path="/exam-prep/:section/training" element={<ExamSection training />} />
          <Route path="/exam-prep/:section/:sessionId" element={<p>Exam exercise</p>} />
        </Routes>
        <Probe />
      </MemoryRouter>,
    );
    expect(screen.getByText(en.examTraining.questions.line)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Start training (2 exercises)" }));
    await waitFor(() => expect(probe()).toBe("/exam-prep/CE/41"));
    expect(api.startExamTraining).toHaveBeenCalledWith("CE", { level: "B1" });
    expect(api.startExamSession).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem("exam_session_41")).kind).toBe("training");
  });
});
