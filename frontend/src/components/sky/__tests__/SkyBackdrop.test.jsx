import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render } from "@testing-library/react";

const sky = vi.hoisted(() => ({ value: { phase: "day", weather: "clear", dark: false } }));
vi.mock("../../../contexts/SkyContext", () => ({ useSky: () => sky.value }));

import SkyBackdrop from "../SkyBackdrop";

describe("SkyBackdrop", () => {
  it("is aria-hidden and shows no stars by day", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("[data-star]")).toHaveLength(0);
  });

  it("shows six stars at night", () => {
    sky.value = { phase: "night", weather: "clear", dark: true };
    const { container } = render(<SkyBackdrop />);
    expect(container.querySelectorAll("[data-star]")).toHaveLength(6);
  });

  it("draws the glow with the glow opacity variable", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    expect(container.querySelector("[data-glow]").style.opacity).toBe("var(--sky-glow-opacity)");
  });

  // A soft hill, not a flat band with a hard top edge.
  it("draws the ground as one blurred ellipse", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    const ground = container.querySelectorAll("[data-ground]");
    expect(ground).toHaveLength(1);
    expect(ground[0]).toHaveClass("rounded-[50%]");
    expect(ground[0].style.filter).toMatch(/^blur\(\d+px\)$/);
    expect(ground[0].style.background).toBe("var(--sky-ground)");
  });

  it.each(["charcoal", "black", "forest"])("the dark theme %s keeps the stars", (phase) => {
    sky.value = { phase, weather: "clear", dark: true };
    const { container } = render(<SkyBackdrop />);
    expect(container.querySelectorAll("[data-star]")).toHaveLength(6);
  });

  describe("the fade", () => {
    const root = document.documentElement;
    const wear = (phase, field) => {
      sky.value = { phase, weather: "clear", dark: false };
      return () => root.style.setProperty("--sky-field", field);
    };
    const layers = (container) => [...container.firstChild.children];
    afterEach(() => {
      vi.useRealTimers();
      root.style.removeProperty("--sky-field");
    });

    it("goes from one theme to the next over three seconds, and never on the first paint", () => {
      vi.useFakeTimers();
      wear("garden", "rgb(1, 2, 3)")();
      const { container, rerender } = render(<SkyBackdrop />);
      expect(layers(container)).toHaveLength(1);

      const paint = wear("lilac", "rgb(4, 5, 6)");
      rerender(<SkyBackdrop />);
      paint();
      // The old colours lie on top, whole, then fade out.
      expect(layers(container)).toHaveLength(2);
      const old = layers(container)[1];
      expect(old.style.background).toBe("rgb(1, 2, 3)");
      expect(old.style.opacity).toBe("1");
      act(() => vi.advanceTimersByTime(50));
      expect(old.style.opacity).toBe("0");
      expect(old.style.transition).toContain("3000ms");
      act(() => vi.advanceTimersByTime(3200));
      expect(layers(container)).toHaveLength(1);
    });

    // Arrow keys run through the themes faster than a fade lasts.
    it("starts again whole when the theme changes during a fade", () => {
      vi.useFakeTimers();
      wear("garden", "rgb(1, 2, 3)")();
      const { container, rerender } = render(<SkyBackdrop />);
      const lilac = wear("lilac", "rgb(4, 5, 6)");
      rerender(<SkyBackdrop />);
      lilac();
      act(() => vi.advanceTimersByTime(1000));
      wear("mist", "rgb(7, 8, 9)");
      rerender(<SkyBackdrop />);
      const old = layers(container)[1];
      expect(old.style.background).toBe("rgb(4, 5, 6)");
      expect(old.style.opacity).toBe("1");
      expect(old.style.transition).not.toContain("3000ms");
      act(() => vi.advanceTimersByTime(50));
      expect(old.style.opacity).toBe("0");
      act(() => vi.advanceTimersByTime(2900));
      expect(layers(container)).toHaveLength(2);
      act(() => vi.advanceTimersByTime(300));
      expect(layers(container)).toHaveLength(1);
    });
  });
});
