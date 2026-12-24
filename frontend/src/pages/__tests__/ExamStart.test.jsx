import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getExamHub: vi.fn(), startExamMode: vi.fn() }));
vi.mock("../../api/examPrep", () => ({ getExamHub: api.getExamHub, startExamMode: api.startExamMode }));

import ExamStart from "../ExamStart";

const S = en.examMode.start;

// The server's sizes: 15 questions, 90 s each in reading and 60 s in listening.
const SECONDS = { CE: 90, CO: 60 };
const hub = (unfinished = {}, extra = {}) => ({
  data: {
    sections: ["CO", "CE", "EE", "EO"].map((code) => ({
      code,
      unfinished_exam: unfinished[code] ?? null,
      exam_short_available: code in SECONDS,
      ...(code in SECONDS ? { exam_mode: { max_questions: 15, seconds_per_question: SECONDS[code] } } : {}),
      ...extra[code],
    })),
  },
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const renderAt = (section = "CE") =>
  render(
    <MemoryRouter initialEntries={[`/exam-prep/${section}/exam/start`]}>
      <Routes>
        <Route path="exam-prep/:section/exam/start" element={<ExamStart />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

const startButton = () => screen.findByRole("button", { name: S.start });
const where = () => screen.getByTestId("where").textContent;

beforeEach(() => {
  vi.clearAllMocks();
  api.getExamHub.mockResolvedValue(hub());
  api.startExamMode.mockResolvedValue({ data: { session_id: 91 } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("ExamStart", () => {
  it("is on the sky in focus, declared before the running test", () => {
    expect(shellRoute("exam-prep/:section/exam/start")).toEqual({
      element: "<Surface sky focus><ExamStart /></Surface>",
      inGroup: false,
    });
  });

  it("shows the section, the size of the test and the timer choice, with timer by default", async () => {
    renderAt("CO");
    expect(await screen.findByRole("heading", { level: 1, name: "TCF, Compréhension orale" })).toBeInTheDocument();
    expect(await screen.findByText("Short test, up to 15 questions")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: S.timer })).toBeInTheDocument();
    const timed = screen.getByRole("radio", { name: S.timed });
    expect(timed).toBeChecked();
    // Listening: 15 questions of 60 s.
    expect(timed).toHaveAccessibleDescription("Up to 15 min, with pauses allowed.");
    expect(screen.getByRole("radio", { name: S.untimed })).toHaveAccessibleDescription(S.untimedLine);
    expect(screen.getByRole("link", { name: S.back })).toHaveAttribute("href", "/exam-prep");
    expect(screen.queryByRole("link", { name: S.resume })).not.toBeInTheDocument();
    expect(api.startExamMode).not.toHaveBeenCalled();
  });

  it("says how long the timed reading test is, from the server's sizes", async () => {
    await i18n.changeLanguage("fr");
    renderAt("CE");
    // 15 questions of 90 s: 22.5 min, rounded up.
    expect(await screen.findByRole("radio", { name: fr.examMode.start.timed })).toHaveAccessibleDescription(
      "Jusqu'à 23 min, avec pause possible.",
    );
  });

  it("has nothing to start where the server has no short test to draw", async () => {
    // A learner of English, or a section with nothing to draw.
    api.getExamHub.mockResolvedValue(hub({}, { CE: { exam_short_available: false } }));
    renderAt("CE");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examMode.page.notFound);
    expect(screen.queryByRole("button", { name: S.start })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("starts a timed test and goes to it", async () => {
    renderAt();
    await userEvent.click(await startButton());
    expect(api.startExamMode).toHaveBeenCalledWith("CE", { timed: true });
    await waitFor(() => expect(where()).toBe("/exam-prep/CE/exam/91"));
  });

  it("starts an untimed test when Without timer is chosen", async () => {
    renderAt();
    await startButton();
    await userEvent.click(screen.getByRole("radio", { name: S.untimed }));
    await userEvent.click(screen.getByRole("button", { name: S.start }));
    expect(api.startExamMode).toHaveBeenCalledWith("CE", { timed: false });
    await waitFor(() => expect(where()).toBe("/exam-prep/CE/exam/91"));
  });

  it("starts once while the request is on its way", async () => {
    api.startExamMode.mockReturnValue(new Promise(() => {}));
    renderAt();
    const button = await startButton();
    await userEvent.click(button);
    await userEvent.click(button);
    expect(api.startExamMode).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
  });

  it("warns about the section's unfinished test and links to it", async () => {
    api.getExamHub.mockResolvedValue(hub({ CE: { session_id: 77 } }));
    renderAt();
    expect(await screen.findByText(S.unfinished)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: S.resume })).toHaveAttribute("href", "/exam-prep/CE/exam/77");
  });

  it("says nothing of another section's unfinished test", async () => {
    api.getExamHub.mockResolvedValue(hub({ CO: { session_id: 78 } }));
    renderAt();
    await startButton();
    expect(screen.queryByText(S.unfinished)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: S.resume })).not.toBeInTheDocument();
  });

  it.each([
    ["audio_not_ready", 409, "audioNotReady"],
    ["anything else", 500, "startFailed"],
  ])("says why on %s and stays", async (code, status, key) => {
    api.startExamMode.mockRejectedValue({ response: { status, data: { code } } });
    renderAt();
    await userEvent.click(await startButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examMode.hub[key]);
    expect(where()).toBe("/exam-prep/CE/exam/start");
    expect(screen.getByRole("button", { name: S.start })).toBeEnabled();
  });

  it("offers Retry when the hub cannot load", async () => {
    api.getExamHub.mockRejectedValueOnce(new Error("boom"));
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examMode.page.loadFailed);
    await userEvent.click(screen.getByRole("button", { name: en.examMode.page.retry }));
    expect(await startButton()).toBeInTheDocument();
  });

  it.each(["EO", "XY"])("has nothing to start for %s", async (section) => {
    renderAt(section);
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examMode.page.notFound);
    expect(screen.getByRole("link", { name: S.back })).toHaveAttribute("href", "/exam-prep");
    expect(screen.queryByRole("button", { name: S.start })).not.toBeInTheDocument();
    expect(api.getExamHub).not.toHaveBeenCalled();
  });

  it("speaks French with tu", async () => {
    await i18n.changeLanguage("fr");
    renderAt();
    expect(await screen.findByRole("button", { name: fr.examMode.start.start })).toBeInTheDocument();
    expect(screen.getByText("Épreuve courte, jusqu'à 15 questions")).toBeInTheDocument();
    expect(fr.examMode.start.unfinished).toBe(
      "Tu as une épreuve en cours. Si tu en commences une nouvelle, celle-ci sera terminée avec tes réponses.",
    );
    expect(JSON.stringify(fr.examMode.start)).not.toMatch(/\bvous\b|[\u2013\u2014]/i);
  });
});

// Writing: the full test of three tasks, or one of them.
const TASKS = [
  { task_number: 1, word_min: 60, word_max: 120, seconds: 900 },
  { task_number: 2, word_min: 120, word_max: 150, seconds: 1200 },
  { task_number: 3, word_min: 120, word_max: 180, seconds: 1500 },
];
const writingHub = (unfinished = {}, extra = {}) =>
  hub(unfinished, {
    EE: { exam_short_available: true, exam_mode: { full_seconds: 3600, tasks: TASKS }, ...extra },
  });

describe("ExamStart, writing", () => {
  beforeEach(() => {
    api.getExamHub.mockResolvedValue(writingHub());
  });

  const radio = (name) => screen.getByRole("radio", { name });
  const taskName = (n) => `Task ${n}`;

  it("offers the full test by default, with the timer, and no task picker", async () => {
    renderAt("EE");
    expect(await screen.findByRole("heading", { level: 1, name: "TCF, Expression écrite" })).toBeInTheDocument();
    expect(await screen.findByRole("group", { name: S.what })).toBeInTheDocument();
    expect(radio(S.full)).toBeChecked();
    expect(radio(S.full)).toHaveAccessibleDescription("3 tasks, 60 min");
    expect(radio(S.one)).not.toBeChecked();
    expect(screen.queryByRole("group", { name: S.which })).not.toBeInTheDocument();
    expect(radio(S.timed)).toBeChecked();
    expect(radio(S.timed)).toHaveAccessibleDescription("Up to 60 min, with pauses allowed.");
    expect(screen.getByText(S.wordRule)).toBeInTheDocument();
    expect(screen.queryByText(/Short test/)).not.toBeInTheDocument();
  });

  it("picks a task, task 1 first, and the minutes follow the choice", async () => {
    renderAt("EE");
    await startButton();
    await userEvent.click(radio(S.one));
    const picker = screen.getByRole("group", { name: S.which });
    expect(within(picker).getAllByRole("radio")).toHaveLength(3);
    expect(radio(taskName(1))).toBeChecked();
    expect(radio(taskName(1))).toHaveAccessibleDescription("60 to 120 words, 15 min");
    expect(radio(taskName(2))).toHaveAccessibleDescription("120 to 150 words, 20 min");
    expect(radio(taskName(3))).toHaveAccessibleDescription("120 to 180 words, 25 min");
    expect(radio(S.timed)).toHaveAccessibleDescription("Up to 15 min, with pauses allowed.");
    await userEvent.click(radio(taskName(3)));
    expect(radio(S.timed)).toHaveAccessibleDescription("Up to 25 min, with pauses allowed.");
    await userEvent.click(radio(S.full));
    expect(radio(S.timed)).toHaveAccessibleDescription("Up to 60 min, with pauses allowed.");
  });

  it("starts the full test", async () => {
    renderAt("EE");
    await userEvent.click(await startButton());
    expect(api.startExamMode).toHaveBeenCalledWith("EE", { timed: true, kind: "exam_full" });
    await waitFor(() => expect(where()).toBe("/exam-prep/EE/exam/91"));
  });

  it("starts one task, the chosen one, without timer", async () => {
    renderAt("EE");
    await startButton();
    await userEvent.click(radio(S.one));
    await userEvent.click(radio(taskName(2)));
    await userEvent.click(radio(S.untimed));
    await userEvent.click(screen.getByRole("button", { name: S.start }));
    expect(api.startExamMode).toHaveBeenCalledWith("EE", { timed: false, kind: "exam_short", taskNumber: 2 });
    await waitFor(() => expect(where()).toBe("/exam-prep/EE/exam/91"));
  });

  it("warns about an unfinished writing test and links to it", async () => {
    api.getExamHub.mockResolvedValue(writingHub({ EE: { session_id: 79 } }));
    renderAt("EE");
    expect(await screen.findByText(S.unfinished)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: S.resume })).toHaveAttribute("href", "/exam-prep/EE/exam/79");
  });

  it("has nothing to start with no checked set", async () => {
    api.getExamHub.mockResolvedValue(writingHub({}, { exam_short_available: false }));
    renderAt("EE");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examMode.page.notFound);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("speaks French", async () => {
    await i18n.changeLanguage("fr");
    renderAt("EE");
    expect(await screen.findByRole("group", { name: "Ce que tu passes" })).toBeInTheDocument();
    expect(radio("Épreuve complète")).toHaveAccessibleDescription("3 tâches, 60 min");
    await userEvent.click(radio("Une tâche"));
    expect(screen.getByRole("group", { name: "Quelle tâche" })).toBeInTheDocument();
    expect(radio("Tâche 1")).toHaveAccessibleDescription("60 à 120 mots, 15 min");
    expect(screen.getByText("Un mot = ce qui est entre deux espaces.")).toBeInTheDocument();
  });
});
