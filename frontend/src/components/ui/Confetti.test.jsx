import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import Confetti from "./Confetti";

afterEach(() => vi.useRealTimers());

const pieces = (container) => [...container.querySelectorAll(".animate-confetti-fall")];

describe("Confetti", () => {
  it("draws its pieces once, keeps them in place, then goes", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Confetti count={5} duration={100} />);
    const first = pieces(container).map((p) => p.getAttribute("style"));
    expect(first).toHaveLength(5);
    rerender(<Confetti count={5} duration={100} />);
    expect(pieces(container).map((p) => p.getAttribute("style"))).toEqual(first);
    act(() => vi.advanceTimersByTime(300));
    expect(pieces(container)).toHaveLength(0);
  });
});
