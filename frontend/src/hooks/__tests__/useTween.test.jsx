import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTween } from "../useTween";

// Frames by hand, 16 ms apart in a time of their own.
function frames(moves = true) {
  let queue = [];
  let time = 0;
  vi.stubGlobal("matchMedia", (query) => ({ matches: moves && query.includes("no-preference") }));
  vi.stubGlobal("requestAnimationFrame", (fn) => queue.push(fn));
  vi.stubGlobal("cancelAnimationFrame", () => (queue = []));
  return (ms) => {
    for (const end = time + ms; time < end; time += 16) {
      const run = queue;
      queue = [];
      act(() => run.forEach((fn) => fn(time)));
    }
    return queue.length;
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("useTween", () => {
  it("is simply there without a start, and with reduced motion", () => {
    frames();
    expect(renderHook(() => useTween([6])).result.current).toEqual([6]);
    frames(false);
    expect(renderHook(() => useTween([6], { from: [0] })).result.current).toEqual([6]);
  });

  it("moves from its start to its value once, after the delay, then rests", () => {
    const run = frames();
    const { result } = renderHook(() => useTween([10], { from: [0], delay: 160, duration: 320 }));
    expect(result.current).toEqual([0]);
    run(160);
    expect(result.current).toEqual([0]);
    run(160);
    expect(result.current[0]).toBeGreaterThan(5);
    expect(result.current[0]).toBeLessThan(10);
    expect(run(400)).toBe(0);
    expect(result.current).toEqual([10]);
  });

  it("goes on from where it is when the value changes", () => {
    const run = frames();
    const { result, rerender } = renderHook(({ v }) => useTween([v], { duration: 160 }), { initialProps: { v: 4 } });
    rerender({ v: 8 });
    expect(result.current).toEqual([4]);
    run(400);
    expect(result.current).toEqual([8]);
  });
});
