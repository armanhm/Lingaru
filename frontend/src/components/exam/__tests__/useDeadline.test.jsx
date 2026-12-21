import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useDeadline } from "../useDeadline";

describe("useDeadline", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:30.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  // The device clock is 30 s ahead of the server.
  const serverNow = "2026-12-20T10:00:00.000Z";
  const deadlineAt = "2026-12-20T10:01:30.000Z";

  it("counts from the server's clock, not the device's, and ticks each second", () => {
    const { result } = renderHook(() => useDeadline(deadlineAt, serverNow));
    expect(result.current).toEqual({ secondsLeft: 90, expired: false });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.secondsLeft).toBe(89);
  });

  it("expires at 0 and never goes below", () => {
    const { result } = renderHook(() => useDeadline(deadlineAt, serverNow));
    act(() => vi.advanceTimersByTime(90_000));
    expect(result.current).toEqual({ secondsLeft: 0, expired: true });
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toEqual({ secondsLeft: 0, expired: true });
  });

  it("takes a new deadline from a resume", () => {
    const { result, rerender } = renderHook(({ d }) => useDeadline(d, serverNow), {
      initialProps: { d: deadlineAt },
    });
    rerender({ d: "2026-12-20T10:00:40.000Z" });
    expect(result.current.secondsLeft).toBe(40);
  });

  it("is not started, and does not tick, without valid dates", () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    const { result } = renderHook(() => useDeadline(undefined, "nope"));
    expect(result.current).toEqual({ secondsLeft: null, expired: false });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("stops its interval once it reaches 0", () => {
    renderHook(() => useDeadline(deadlineAt, serverNow));
    act(() => vi.advanceTimersByTime(90_000));
    expect(vi.getTimerCount()).toBe(0);
  });
});
