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
    const VARS = ["--sky-field", "--sky-glow", "--sky-ground", "--sky-glow-opacity"];
    const paint = (field, opacity = "0.5") =>
      [field, field, field, opacity].forEach((value, i) => root.style.setProperty(VARS[i], value));
    // Like the provider: the new attributes are written after the backdrop's
    // layout effect, so that one still reads the old colours.
    const go = (rerender, value, field, opacity) => {
      sky.value = { weather: "clear", dark: false, ...value };
      rerender(<SkyBackdrop />);
      paint(field, opacity);
    };
    const start = (value, field) => {
      vi.useFakeTimers();
      sky.value = { weather: "clear", dark: false, ...value };
      paint(field);
      return render(<SkyBackdrop />);
    };
    const chosen = (theme) => ({ phase: theme, theme });
    const layers = (container) => [...container.firstChild.children];
    const pass = (ms) => act(() => vi.advanceTimersByTime(ms));
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      VARS.forEach((name) => root.style.removeProperty(name));
    });

    it("is quick when the learner chooses another theme, and never on the first paint", () => {
      const { container, rerender } = start(chosen("garden"), "#010203");
      expect(layers(container)).toHaveLength(1);

      go(rerender, chosen("lilac"), "#040506");
      // The old colours lie on top, whole, then fade out.
      expect(layers(container)).toHaveLength(2);
      const old = layers(container)[1];
      expect(old.style.background).toBe("rgb(1, 2, 3)");
      expect(old.style.opacity).toBe("1");
      pass(50);
      expect(old.style.opacity).toBe("0");
      expect(old.style.transition).toContain("opacity 300ms");
      pass(400);
      expect(layers(container)).toHaveLength(1);
    });

    it.each([
      ["the hour", { phase: "evening", weather: "clear" }],
      ["the weather", { phase: "day", weather: "rain" }],
    ])("takes three seconds when the living sky moves on: %s", (_, next) => {
      const { container, rerender } = start({ phase: "day", theme: "sky" }, "#010203");
      go(rerender, { ...next, theme: "sky" }, "#040506");
      const old = layers(container)[1];
      pass(50);
      expect(old.style.transition).toContain("opacity 3000ms");
      pass(2900);
      expect(layers(container)).toHaveLength(2);
      pass(300);
      expect(layers(container)).toHaveLength(1);
    });

    // Following the sky into the very sky it shows changes no colour; the sky's
    // next change is its own and slow again.
    it("remembers a choice that changed no colour", () => {
      const { container, rerender } = start({ phase: "day", theme: "day" }, "#010203");
      go(rerender, { phase: "day", theme: "sky" }, "#010203");
      expect(layers(container)).toHaveLength(1);
      go(rerender, { phase: "evening", theme: "sky" }, "#040506");
      pass(50);
      expect(layers(container)[1].style.transition).toContain("opacity 3000ms");
    });

    // Arrow keys run through the themes faster than a fade lasts. What was on
    // the screen goes on: a mix of the two, never an older theme in full.
    it("goes on from the mix on the screen when a choice comes during a fade", () => {
      const { container, rerender } = start(chosen("garden"), "#000000");
      go(rerender, chosen("lilac"), "#646464", "0.1");
      pass(100);
      // A quarter of the garden is still there (the browser's running transition).
      layers(container)[1].style.opacity = "0.25";
      go(rerender, chosen("mist"), "#C8C8C8");
      const old = layers(container)[1];
      expect(old.style.background).toBe("rgb(75, 75, 75)");
      expect(Number(old.querySelector("[data-glow]").style.opacity)).toBeCloseTo(0.2);
      expect(old.style.opacity).toBe("1");
      expect(old.style.transition).not.toContain("300ms");
      pass(50);
      expect(old.style.opacity).toBe("0");
      pass(400);
      expect(layers(container)).toHaveLength(1);
    });

    it("a choice cuts a slow fade of the sky short", () => {
      const { container, rerender } = start({ phase: "day", theme: "sky" }, "#000000");
      go(rerender, { phase: "evening", theme: "sky" }, "#646464");
      pass(1000);
      layers(container)[1].style.opacity = "0.5";
      go(rerender, chosen("black"), "#050506");
      pass(50);
      const old = layers(container)[1];
      expect(old.style.background).toBe("rgb(50, 50, 50)");
      expect(old.style.transition).toContain("opacity 300ms");
      pass(400);
      expect(layers(container)).toHaveLength(1);
    });

    it("changes at once with reduced motion", () => {
      vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("reduced-motion") }));
      const { container, rerender } = start(chosen("garden"), "#010203");
      go(rerender, chosen("forest"), "#040506");
      expect(layers(container)).toHaveLength(1);
    });
  });
});
