import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useExamClock } from "../useExamClock";

// The device clock is 30 s ahead of the server.
const serverNow = "2026-12-20T10:00:00.000Z";

const running = {
  timed: true,
  paused: false,
  deadline_at: "2026-12-20T10:01:30.000Z",
  server_now: serverNow,
  remaining_seconds: 90,
  elapsed_seconds: 20,
};
const paused = { ...running, paused: true, remaining_seconds: 75 };
const untimed = { ...running, timed: false, deadline_at: null, remaining_seconds: null };

const clockOf = (clock) => renderHook((c) => useExamClock(c), { initialProps: clock });
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

describe("useExamClock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:30.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("counts down to the deadline while timed and running", () => {
    const { result } = clockOf(running);
    expect(result.current).toEqual({ mode: "countdown", seconds: 90, expired: false, paused: false });
    wait(10_000);
    expect(result.current.seconds).toBe(80);
    wait(80_000);
    expect(result.current).toEqual({ mode: "countdown", seconds: 0, expired: true, paused: false });
  });

  it("stands still while paused, and never expires then", () => {
    const { result } = clockOf(paused);
    const frozen = { mode: "countdown", seconds: 75, expired: false, paused: true };
    expect(result.current).toEqual(frozen);
    wait(10_000);
    expect(result.current).toEqual(frozen);
    wait(200_000);
    expect(result.current).toEqual(frozen);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts time spent when untimed", () => {
    const { result } = clockOf(untimed);
    expect(result.current).toEqual({ mode: "elapsed", seconds: 20, expired: false, paused: false });
    wait(10_000);
    expect(result.current.seconds).toBe(30);
  });

  it("stands still when untimed and paused", () => {
    const { result } = clockOf({ ...untimed, paused: true });
    wait(10_000);
    expect(result.current).toEqual({ mode: "elapsed", seconds: 20, expired: false, paused: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts again from a new body after a pause", () => {
    const { result, rerender } = clockOf(untimed);
    wait(10_000);
    rerender({ ...untimed, paused: true, elapsed_seconds: 30, server_now: "2026-12-20T10:00:10.000Z" });
    wait(60_000);
    expect(result.current.seconds).toBe(30);
    rerender({ ...untimed, elapsed_seconds: 30, server_now: "2026-12-20T10:01:10.000Z" });
    expect(result.current.seconds).toBe(30);
    wait(5000);
    expect(result.current.seconds).toBe(35);
  });

  it("counts down again from a new deadline after a pause", () => {
    const { result, rerender } = clockOf(paused);
    wait(60_000);
    rerender({ ...running, deadline_at: "2026-12-20T10:02:15.000Z", server_now: "2026-12-20T10:01:00.000Z" });
    expect(result.current.seconds).toBe(75);
    wait(5000);
    expect(result.current.seconds).toBe(70);
  });

  it("has nothing to show before the body arrives, then starts", () => {
    const { result, rerender } = clockOf(undefined);
    expect(result.current).toEqual({ mode: "countdown", seconds: null, expired: false, paused: false });
    wait(10_000);
    rerender(untimed);
    expect(result.current.seconds).toBe(20);
  });
});
