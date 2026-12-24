import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../client", () => ({
  default: { get: vi.fn(), post: vi.fn() },
  postKeepalive: vi.fn(),
}));

import client, { postKeepalive } from "../client";
import {
  pollExamGrading,
  ExamGradingPollError,
  startExamMode,
  pauseExamSession,
  unpauseExamSession,
  saveExamDraft,
  saveExamDraftOnHide,
  regradeExamResponse,
} from "../examPrep";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("pollExamGrading", () => {
  it("stops polling when its signal aborts", async () => {
    client.get.mockResolvedValue({ data: { status: "pending" } });
    const controller = new AbortController();
    const polled = pollExamGrading(7, { signal: controller.signal });
    const settled = polled.then(
      () => "resolved",
      (err) => err,
    );
    // The first request is on its way; leave before the next one.
    await vi.advanceTimersByTimeAsync(0);
    expect(client.get).toHaveBeenCalledTimes(1);
    controller.abort();
    await vi.advanceTimersByTimeAsync(5000);
    const err = await settled;
    expect(err).toBeInstanceOf(ExamGradingPollError);
    expect(err.code).toBe("aborted");
    expect(client.get).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a signal aborted before it starts sends no request", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(pollExamGrading(7, { signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
    expect(client.get).not.toHaveBeenCalled();
  });

  it("without a signal polls as before", async () => {
    client.get
      .mockResolvedValueOnce({ data: { status: "pending" } })
      .mockResolvedValueOnce({ data: { status: "pending" } })
      .mockResolvedValueOnce({ data: { status: "done", grading: { score: 12 } } });
    const polled = pollExamGrading(7);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(polled).resolves.toEqual({ status: "done", grading: { score: 12 } });
    expect(client.get).toHaveBeenCalledTimes(3);
    expect(client.get).toHaveBeenCalledWith("/exam-prep/responses/7/grading/");
  });

  it("without a signal still times out", async () => {
    client.get.mockResolvedValue({ data: { status: "pending" } });
    const polled = pollExamGrading(7, { timeoutMs: 1000 });
    const settled = polled.catch((err) => err);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await settled).toMatchObject({ code: "timeout" });
  });
});

describe("exam mode requests", () => {
  const body = { section: "CE", cefr_level: "A1", kind: "exam_short" };

  it("starts a timed test unless told otherwise", () => {
    startExamMode("CE");
    expect(client.post).toHaveBeenCalledWith("/exam-prep/sessions/start/", { ...body, timed: true });
  });

  it("starts an untimed test", () => {
    startExamMode("CE", { timed: false });
    expect(client.post).toHaveBeenCalledWith("/exam-prep/sessions/start/", { ...body, timed: false });
  });

  it("starts a full writing test", () => {
    startExamMode("EE", { kind: "exam_full", timed: false });
    expect(client.post).toHaveBeenCalledWith("/exam-prep/sessions/start/", {
      section: "EE",
      cefr_level: "A1",
      kind: "exam_full",
      timed: false,
    });
  });

  it("starts one writing task", () => {
    startExamMode("EE", { taskNumber: 2 });
    expect(client.post).toHaveBeenCalledWith("/exam-prep/sessions/start/", {
      ...body,
      section: "EE",
      timed: true,
      task_number: 2,
    });
  });

  it("saves a draft", () => {
    saveExamDraft(91, { exerciseId: 4, text: "Bonjour", seq: 3 });
    expect(client.post).toHaveBeenCalledWith(
      "/exam-prep/sessions/91/draft/",
      { exercise_id: 4, text: "Bonjour", seq: 3 },
      { timeout: 15000 },
    );
  });

  it("saves a draft as the page is hidden by the request that outlives the page", async () => {
    postKeepalive.mockResolvedValue({ data: { saved_seq: 3, stored: true } });
    const reply = await saveExamDraftOnHide(91, { exerciseId: 4, text: "Bonjour", seq: 3 });
    expect(reply).toEqual({ data: { saved_seq: 3, stored: true } });
    expect(postKeepalive).toHaveBeenCalledWith("/exam-prep/sessions/91/draft/", {
      exercise_id: 4,
      text: "Bonjour",
      seq: 3,
    });
    expect(client.post).not.toHaveBeenCalled();
  });

  it("asks for a regrade", () => {
    regradeExamResponse(12);
    expect(client.post).toHaveBeenCalledWith("/exam-prep/responses/12/regrade/");
  });

  it("pauses and unpauses a session", () => {
    pauseExamSession(91);
    unpauseExamSession(91);
    expect(client.post.mock.calls).toEqual([
      ["/exam-prep/sessions/91/pause/"],
      ["/exam-prep/sessions/91/unpause/"],
    ]);
  });
});
