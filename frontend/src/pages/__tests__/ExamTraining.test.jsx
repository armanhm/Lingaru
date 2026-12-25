import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../locales/en.json";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({
  getExamHub: vi.fn(),
  startExamTraining: vi.fn(),
  startExamSession: vi.fn(),
  getExamExercises: vi.fn(),
}));
vi.mock("../../api/examPrep", () => api);
let user;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));

import ExamTraining from "../ExamTraining";

const TASKS = [
  { task_number: 1, word_min: 60, word_max: 120, seconds: 900 },
  { task_number: 2, word_min: 120, word_max: 150, seconds: 1200 },
  { task_number: 3, word_min: 120, word_max: 180, seconds: 1500 },
];
const hub = (extra) => ({
  data: {
    sections: [
      { code: "EE", training_available: true, unfinished_training: null, exam_mode: { tasks: TASKS }, ...extra },
    ],
  },
});

const Probe = () => <p data-testid="probe" data-state={JSON.stringify(useLocation().state)}>{useLocation().pathname}</p>;
const renderPage = (section = "EE") =>
  render(
    <MemoryRouter initialEntries={[`/exam-prep/${section}/training`]}>
      <Routes>
        <Route path="/exam-prep/:section/training" element={<ExamTraining />} />
        <Route path="*" element={null} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  );
const at = () => screen.getByTestId("probe").textContent;

beforeEach(() => {
  vi.resetAllMocks();
  user = { target_language: "fr" };
  api.getExamHub.mockResolvedValue(hub());
  api.startExamTraining.mockResolvedValue({ data: { session_id: 7 } });
});

describe("ExamTraining, writing", () => {
  it("is a library on the sky", () => {
    expect(shellRoute("exam-prep/:section/training")).toEqual({
      element: "<Surface sky><ExamTraining /></Surface>",
      inGroup: false,
    });
  });

  it("offers the three tasks and starts the one chosen, once", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Which task" });
    const tasks = within(list).getAllByRole("button");
    expect(tasks.map((b) => b.textContent)).toEqual([
      "Task 1 A short message 60 to 120 words",
      "Task 2 A story or an article 120 to 150 words",
      "Task 3 Your opinion on two documents 120 to 180 words",
    ]);
    api.startExamTraining.mockResolvedValue({ data: { session_id: 7, replaced_session_id: 5 } });
    await userEvent.dblClick(tasks[1]);
    expect(api.startExamTraining).toHaveBeenCalledTimes(1);
    expect(api.startExamTraining).toHaveBeenCalledWith("EE", { taskNumber: 2 });
    expect(screen.getByTestId("probe").dataset.state).toBe('{"replaced":5}');
    expect(at()).toBe("/exam-prep/EE/training/7");
  });

  it("leads back to the text in progress and says what a new one does to it", async () => {
    api.getExamHub.mockResolvedValue(hub({ unfinished_training: { session_id: 5 } }));
    renderPage();
    expect(await screen.findByText(en.examTraining.start.unfinished)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go on with my text" })).toHaveAttribute("href", "/exam-prep/EE/training/5");
  });

  it("says so when it could not start, and can be tried again", async () => {
    api.startExamTraining.mockRejectedValueOnce(new Error("500"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /Task 1/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examTraining.start.failed);
    await userEvent.click(screen.getByRole("button", { name: /Task 1/ }));
    expect(at()).toBe("/exam-prep/EE/training/7");
  });

  it("says calmly that a task is in the open exam, and another one can be chosen", async () => {
    api.startExamTraining.mockRejectedValueOnce({ response: { status: 409, data: { code: "task_in_exam" } } });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /Task 1/ }));
    expect(await screen.findByText(en.examTraining.start.inExam)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(en.examTraining.start.inExam);
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Task 2/ }));
    expect(at()).toBe("/exam-prep/EE/training/7");
  });

  it("leads back to the last marked text, when there is one", async () => {
    const { unmount } = renderPage();
    await screen.findByRole("list", { name: "Which task" });
    expect(screen.queryByRole("link", { name: en.examTraining.start.last })).toBeNull();
    unmount();
    api.getExamHub.mockResolvedValue(hub({ last_training: { session_id: 4 } }));
    renderPage();
    expect(await screen.findByRole("link", { name: en.examTraining.start.last })).toHaveAttribute(
      "href",
      "/exam-prep/EE/training/4",
    );
  });

  it("says so when there is no task, and loads again after a failure", async () => {
    api.getExamHub.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(hub({ training_available: false }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: en.common.retry }));
    expect(await screen.findByText(en.examTraining.none)).toBeInTheDocument();
  });

  it.each([
    ["a learner of English", "en", "EE"],
    ["speaking", "fr", "EO"],
    ["an unknown section", "fr", "XY"],
  ])("is not for %s", async (_, language, section) => {
    user = { target_language: language };
    renderPage(section);
    expect(at()).toBe("/exam-prep");
    expect(api.getExamHub).not.toHaveBeenCalled();
  });
});
