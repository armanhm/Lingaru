import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

import {
  completeExamSession,
  resumeExamSession,
  saveExamDraft,
  saveExamDraftOnHide,
  unblockTraining,
} from "../../api/examPrep";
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
    expect(text).toHaveValue("Salut Je suis désolé, mais Lina ! Je t'écris pour te proposer ");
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

  it("the link to that marking saves first, and asks as the bar does", async () => {
    saveExamDraft.mockRejectedValue(new Error("offline"));
    renderPage({ replaced: 11 });
    fireEvent.change(await area(), { target: { value: "Salut" } });
    await userEvent.click(screen.getByRole("link", { name: "See its marking" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(resumeExamSession).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep writing" }));
    expect(await area()).toHaveValue("Salut");

    saveExamDraft.mockImplementation((id, { seq }) => Promise.resolve({ data: { saved_seq: seq, stored: true } }));
    resumeExamSession.mockResolvedValue({ data: { completed: true, session_id: 11, result: RESULT } });
    await userEvent.click(screen.getByRole("link", { name: "See its marking" }));
    expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
    expect(resumeExamSession).toHaveBeenLastCalledWith("11");
    expect(saveExamDraft).toHaveBeenLastCalledWith("12", expect.objectContaining({ text: "Salut" }));
    // Another session: nothing of this text is carried over.
    expect(screen.queryByText("Salut")).toBeNull();
  });

  describe("with the same training open on another device", () => {
    const MINE = "OLD and my own words";
    const THEIRS = "A long text written on the phone";
    let server;
    const show = (state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      return act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    };
    const elsewhere = (text) => Object.assign(server, { text, seq: server.seq + 1 });
    const marked = (text) => ({ ...RESULT, tasks: [{ ...RESULT.tasks[0], text }] });

    beforeEach(() => {
      server = { text: "OLD", seq: 4, closed: false };
      resumeExamSession.mockImplementation(async () => ({
        data: server.closed ? { completed: true, session_id: 12, result: marked(server.text) } : draft(server.text, server.seq),
      }));
      const save = async (_, { text, seq }) => {
        if (server.closed) throw { response: { status: 409, data: { code: "completed" } } };
        if (seq <= server.seq) return { data: { saved_seq: server.seq, stored: false } };
        Object.assign(server, { text, seq });
        return { data: { saved_seq: seq, stored: true } };
      };
      saveExamDraft.mockImplementation(save);
      saveExamDraftOnHide.mockImplementation(save);
      completeExamSession.mockImplementation(async () => {
        if (server.closed) throw { response: { status: 400 } };
        server.closed = true;
        return { data: marked(server.text) };
      });
    });
    afterEach(() => {
      delete document.visibilityState;
    });

    // Types over a text the phone has changed, and leaves by the bar, which saves.
    const collide = async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      elsewhere(THEIRS);
      fireEvent.change(text, { target: { value: MINE } });
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      const heading = await screen.findByRole("heading", { name: en.examTraining.versions.title });
      return heading;
    };
    const version = (name) => screen.getByRole("region", { name });
    const keep = (name) => userEvent.click(within(version(name)).getByRole("button", { name: /^Keep this text/ }));
    const here = en.examTraining.versions.here;
    const there = en.examTraining.versions.there;

    it("shows both texts and changes neither before the choice", async () => {
      const heading = await collide();
      expect(heading).toHaveFocus();
      expect(within(version(here)).getByText(MINE)).toHaveAttribute("lang", "fr");
      expect(version(here)).toHaveTextContent("5 words");
      expect(within(version(there)).getByText(THEIRS)).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      await show("hidden");
      await show("visible");
      expect(server.text).toBe(THEIRS);
      expect(screen.getByText(MINE)).toBeInTheDocument();
    });

    it("goes on with the text of this page and saves it", async () => {
      await collide();
      await keep(here);
      expect(await area()).toHaveValue(MINE);
      await waitFor(() => expect(server.text).toBe(MINE));
      expect(screen.getByRole("region", { name: "Writing training" })).toHaveFocus();
    });

    it("goes on with the other text", async () => {
      await collide();
      await keep(there);
      const text = await area();
      expect(text).toHaveValue(THEIRS);
      expect(server).toMatchObject({ text: THEIRS, seq: 5 });
      fireEvent.change(text, { target: { value: `${THEIRS}.` } });
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      expect(await screen.findByText("Training start")).toBeInTheDocument();
      expect(server.text).toBe(`${THEIRS}.`);
    });

    it("asks again when the other text has changed since", async () => {
      await collide();
      elsewhere("Even newer");
      await keep(here);
      expect(await within(await screen.findByRole("region", { name: there })).findByText("Even newer")).toBeInTheDocument();
      expect(screen.getByText(MINE)).toBeInTheDocument();
      expect(server.text).toBe("Even newer");
    });

    it("copies a text", async () => {
      const user = userEvent.setup();
      await collide();
      await user.click(within(version(there)).getByRole("button", { name: /^Copy/ }));
      expect(await navigator.clipboard.readText()).toBe(THEIRS);
      expect(within(version(there)).getByRole("status")).toHaveTextContent("Copied");
    });

    it("leaving without a choice asks first", async () => {
      await collide();
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      const dialog = await screen.findByRole("dialog", { name: en.examTraining.versions.leaveTitle });
      expect(dialog).toHaveTextContent(en.examTraining.versions.leaveBody);
      await userEvent.click(within(dialog).getByRole("button", { name: en.examTraining.versions.choose }));
      expect(screen.getByText(MINE)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      await userEvent.click(await screen.findByRole("button", { name: "Leave anyway" }));
      expect(await screen.findByText("Training start")).toBeInTheDocument();
      expect(server.text).toBe(THEIRS);
    });

    it("sends nothing to be marked while there are two", async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      elsewhere(THEIRS);
      fireEvent.change(text, { target: { value: MINE } });
      await userEvent.click(finishButton());
      await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Get it marked" }));
      expect(await screen.findByRole("heading", { name: en.examTraining.versions.title })).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(completeExamSession).not.toHaveBeenCalled();
    });

    it("asks nothing when both are the same, or the other one is empty", async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      elsewhere(MINE);
      fireEvent.change(text, { target: { value: MINE } });
      await show("hidden");
      await show("visible");
      expect(await area()).toHaveValue(MINE);
      elsewhere(" ");
      fireEvent.change(text, { target: { value: `${MINE}!` } });
      await show("hidden");
      await waitFor(() => expect(server.text).toBe(`${MINE}!`));
      expect(await area()).toHaveValue(`${MINE}!`);
    });

    it("a tab with nothing unsaved shows the newest text when it is seen again", async () => {
      renderPage();
      await area();
      await effectsRun();
      await show("hidden");
      elsewhere(THEIRS);
      await show("visible");
      await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(THEIRS));
      expect(screen.getByText(en.examTraining.versions.newer)).toHaveAttribute("role", "status");
      const text = await area();
      fireEvent.change(text, { target: { value: `${THEIRS}.` } });
      expect(screen.queryByText(en.examTraining.versions.newer)).toBeNull();
      await show("hidden");
      expect(server.text).toBe(`${THEIRS}.`);
    });

    it("asks before a saved text gives way to one emptied elsewhere", async () => {
      renderPage();
      await area();
      await effectsRun();
      elsewhere(" ");
      await show("visible");
      expect(await screen.findByRole("heading", { name: en.examTraining.versions.title })).toBeInTheDocument();
      expect(within(version(here)).getByText("OLD")).toBeInTheDocument();
      expect(version(there)).toHaveTextContent("0 words");
      const reload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(reload);
      expect(reload.defaultPrevented).toBe(true);
      await keep(here);
      expect(await area()).toHaveValue("OLD");
      await waitFor(() => expect(server.text).toBe("OLD"));
    });

    it("a tab seen again changes nothing when there is nothing newer or no answer", async () => {
      renderPage();
      await area();
      await effectsRun();
      await show("visible");
      expect(await area()).toHaveValue("OLD");
      resumeExamSession.mockRejectedValue(new Error("offline"));
      await show("visible");
      expect(await area()).toHaveValue("OLD");
      expect(screen.queryByText(en.examTraining.versions.newer)).toBeNull();
    });

    it("shows the words that were not marked when the training was ended elsewhere", async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      server.closed = true;
      fireEvent.change(text, { target: { value: MINE } });
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      const kept = await screen.findByRole("region", { name: en.examTraining.versions.unmarked });
      expect(within(kept).getByText(MINE)).toBeInTheDocument();
      expect(within(kept).getByRole("button", { name: /^Copy/ })).toBeInTheDocument();
      expect(screen.getByText("OLD")).toBeInTheDocument();
      expect(completeExamSession).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("keeps those words in sight when the result cannot be read", async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      server.closed = true;
      resumeExamSession.mockRejectedValueOnce(new Error("offline"));
      fireEvent.change(text, { target: { value: MINE } });
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      expect(await screen.findByRole("alert")).toHaveTextContent(en.examTraining.loadFailed);
      expect(screen.getByText(MINE)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: en.common.retry }));
      expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
      expect(screen.getByText(MINE)).toBeInTheDocument();
    });

    it("shows only the result when the marked text is the one on the page", async () => {
      renderPage();
      const text = await area();
      await effectsRun();
      Object.assign(server, { text: MINE, seq: 5, closed: true });
      fireEvent.change(text, { target: { value: MINE } });
      await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
      expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: en.examTraining.versions.unmarked })).toBeNull();
    });

    it("a tab seen again after the training was ended shows its result", async () => {
      renderPage();
      await area();
      await effectsRun();
      server.closed = true;
      await show("visible");
      expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: en.examTraining.versions.unmarked })).toBeNull();
    });
  });

  it("has every word in both languages, with no long dash", () => {
    expect(keyPaths(fr.examTraining)).toEqual(keyPaths(en.examTraining));
    expect(JSON.stringify([en.examTraining, fr.examTraining])).not.toMatch(/[\u2013\u2014]/);
  });
});
