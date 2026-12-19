import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import client from "../client";
import { pollExamGrading, ExamGradingPollError } from "../examPrep";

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
