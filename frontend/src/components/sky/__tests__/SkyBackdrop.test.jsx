import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";

const sky = vi.hoisted(() => ({ value: { phase: "day", weather: "clear", dark: false } }));
vi.mock("../../../contexts/SkyContext", () => ({ useSky: () => sky.value }));

import SkyBackdrop from "../SkyBackdrop";
import { scenePicture } from "../../../design/scenePictures";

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

// The painted themes: the soft picture at once, and the big one over it. What has
// loaded is remembered for the visit, so each test here takes a picture of its own
// or says that it was loaded before.
describe("SkyBackdrop on a painted theme", () => {
  const root = document.documentElement;
  const VARS = ["--sky-field", "--sky-glow", "--sky-ground", "--sky-glow-opacity", "--scene-soft"];
  const SOFT = { day: "url(data:image/webp;base64,ZGF5)", night: "url(data:image/webp;base64,bmlnaHQ=)" };
  const paint = (field, soft = "") =>
    [field, field, field, "0.5", soft].forEach((value, i) => root.style.setProperty(VARS[i], value));
  const scene = (theme, time, sceneTime = "auto") => ({
    phase: `${theme}-${time}`, weather: "clear", dark: time === "night", theme, sceneTime,
  });
  const plain = (theme, dark = false) => ({ phase: theme, weather: "clear", dark, theme, sceneTime: "auto" });
  // Each test an hour after the one before, as what has loaded keeps its time.
  let hour = Date.UTC(2030, 0, 1);
  const show = (value, field = "#010203", soft = SOFT.day) => {
    if (!vi.isFakeTimers()) {
      vi.useFakeTimers();
      vi.setSystemTime((hour += 3_600_000));
    }
    sky.value = value;
    paint(field, soft);
    return render(<SkyBackdrop />);
  };
  const go = (rerender, value, field, soft) => {
    sky.value = value;
    rerender(<SkyBackdrop />);
    paint(field, soft);
  };
  const layers = (container) => [...container.firstChild.children];
  const img = (el) => el.querySelector("img");
  const load = (container) => fireEvent.load(img(layers(container)[0]));
  const pass = (ms) => act(() => vi.advanceTimersByTime(ms));
  const wide = (el) => img(el)?.getAttribute("src");
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    VARS.forEach((name) => root.style.removeProperty(name));
  });

  it("draws the soft picture and the big one over it, and nothing of a sky", () => {
    const { container } = show(scene("mountains", "night"));
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(layers(container)).toHaveLength(1);
    expect(container.querySelector("[data-glow], [data-ground], [data-star]")).toBeNull();
    const soft = container.querySelector("[data-scene-soft]");
    expect(soft.style.backgroundImage).toBe("var(--scene-soft)");
    expect(soft).toHaveClass("absolute", "inset-0", "bg-cover", "bg-bottom");
    // The colour behind both, should the soft one be missing too.
    expect(layers(container)[0].style.background).toBe("var(--sky-field)");
  });

  // The browser takes the tall picture on a phone held upright and the wide one
  // when it is turned; either fills the screen from its foot.
  it("the tall picture for an upright screen, the wide one for the rest, filling it", () => {
    const { container } = show(scene("mountains", "day"));
    const files = scenePicture("mountains-day");
    const source = container.querySelector("picture > source");
    expect(source).toHaveAttribute("media", "(max-aspect-ratio: 3/4)");
    expect(source).toHaveAttribute("srcset", files.tall);
    const image = img(container);
    expect(image).toHaveAttribute("src", files.wide);
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveAttribute("decoding", "async");
    expect(image).toHaveClass("absolute", "inset-0", "size-full", "object-cover", "object-bottom");
    // Hidden (an exercise), it is not even asked for: lazy, and set before the address.
    expect(image).toHaveAttribute("loading", "lazy");
  });

  it("the big picture appears when it has loaded; without it the soft one stays", () => {
    const { container } = show(scene("mountains", "day"));
    expect(img(container)).toHaveClass("opacity-0");
    fireEvent.error(img(container));
    pass(60_000);
    expect(img(container)).toHaveClass("opacity-0");
    expect(container.querySelector("[data-scene-soft]")).toBeInTheDocument();
    load(container);
    expect(img(container)).not.toHaveClass("opacity-0");
    expect(img(container)).toHaveClass("scene-appear");
    expect(img(container).style.animationDelay).toBe("0ms");
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/@utility scene-appear \{\s*animation: scene-appear 0\.3s ease-out;\s*@media \(prefers-reduced-motion: reduce\) \{\s*animation: none;/);
  });

  it("a picture that was loaded before is there at once, in the same frame", () => {
    const first = show(scene("mountains", "day"));
    load(first.container);
    pass(1000);
    first.unmount();
    const { container } = show(scene("mountains", "day"));
    expect(img(container)).not.toHaveClass("opacity-0");
    // Its appearing is over.
    expect(parseInt(img(container).style.animationDelay, 10)).toBeLessThanOrEqual(-300);
    expect(img(container)).toHaveAttribute("decoding", "sync");
    expect(img(container)).toHaveAttribute("loading", "eager");
  });

  // The other shape of the same picture was not loaded: it appears like a new one.
  it("a turned screen does not count as loaded what it never showed", () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(max-aspect-ratio: 3/4)" }));
    const { container, unmount } = show(scene("japanese-garden", "day"));
    load(container);
    unmount();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(img(show(scene("japanese-garden", "day")).container)).toHaveClass("opacity-0");
  });

  it("the shape a turned screen has loaded is remembered as well", () => {
    const { container, rerender, unmount } = show(scene("mountains", "night"));
    load(container);
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(max-aspect-ratio: 3/4)" }));
    load(container);
    pass(1000);
    // It leaves as it is, sharp, and comes back in the same frame.
    go(rerender, plain("garden"), "#040506");
    expect(img(layers(container)[1])).toHaveClass("scene-appear");
    unmount();
    expect(img(show(scene("mountains", "night")).container)).not.toHaveClass("opacity-0");
  });

  // Its words change at once, so the day must not linger under the night's.
  it("the clock moves on: the day fades quickly over the night, with its own picture", () => {
    const { container, rerender } = show(scene("mountains", "day"));
    load(container);
    go(rerender, scene("mountains", "night"), "#040506", SOFT.night);
    const [now, old] = layers(container);
    expect(wide(now)).toBe(scenePicture("mountains-night").wide);
    expect(wide(old)).toBe(scenePicture("mountains-day").wide);
    expect(old.querySelector("[data-scene-soft]").style.backgroundImage).toContain("ZGF5");
    expect(old.querySelector("[data-glow], [data-ground]")).toBeNull();
    pass(50);
    expect(old.style.transition).toContain("opacity 300ms");
    pass(400);
    expect(layers(container)).toHaveLength(1);
    expect(wide(container)).toBe(scenePicture("mountains-night").wide);
  });

  it.each([
    ["the time of the picture", scene("mountains", "night", "night")],
    ["another scene", scene("japanese-garden", "day")],
    ["a sky", plain("garden")],
  ])("is quick when the learner chooses %s", (_, next) => {
    const { container, rerender } = show(scene("mountains", "day"));
    go(rerender, next, "#040506");
    pass(50);
    expect(layers(container)[1].style.transition).toContain("opacity 300ms");
    pass(400);
    expect(layers(container)).toHaveLength(1);
  });

  // A picture on its way out is not worth a request.
  it("a picture that had not loaded leaves as its soft version", () => {
    const { container, rerender } = show(scene("japanese-garden", "night"));
    go(rerender, plain("garden"), "#040506");
    const old = layers(container)[1];
    expect(old.querySelector("[data-scene-soft]")).toBeInTheDocument();
    expect(img(old)).toBeNull();
  });

  // Two pictures cannot be mixed as two colours are: what is left of the older one
  // lies over the newer, and both leave together.
  it("a choice during a fade goes on from what is on the screen", () => {
    const { container, rerender } = show(scene("mountains", "day"), "#010101", SOFT.day);
    load(container);
    go(rerender, plain("garden"), "#020202");
    pass(100);
    layers(container)[1].style.opacity = "0.25";
    go(rerender, plain("lilac"), "#030303");
    const old = layers(container)[1];
    expect(old.style.opacity).toBe("1");
    expect(old.style.background).toBe("rgb(2, 2, 2)");
    const left = old.querySelector("[data-left]");
    expect(left.style.opacity).toBe("0.25");
    expect(wide(left)).toBe(scenePicture("mountains-day").wide);
  });

  it("many quick choices between scenes and skies: few layers, the last one wins and nothing old stays", () => {
    const { container, rerender } = show(scene("mountains", "day"), "#010101", SOFT.day);
    load(container);
    const turns = [
      plain("garden"), scene("mountains", "night", "night"), plain("black", true),
      scene("japanese-garden", "day"), scene("mountains", "day"), scene("japanese-garden", "night", "night"),
    ];
    for (const [i, next] of turns.entries()) {
      go(rerender, next, `#0${i}0${i}0${i}`, next.phase === next.theme ? "" : SOFT.night);
      pass(40);
      expect(layers(container)).toHaveLength(2);
      expect(container.querySelectorAll("[data-left]").length).toBeLessThanOrEqual(1);
      layers(container)[1].style.opacity = "0.8";
    }
    pass(400);
    expect(layers(container)).toHaveLength(1);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(wide(container)).toBe(scenePicture("japanese-garden-night").wide);
  });

  // Not in full at once: it goes on appearing from where it was, while it leaves.
  it("a picture that was still appearing leaves as far as it had come", () => {
    const { container, rerender } = show(scene("japanese-garden", "day"));
    load(container);
    pass(120);
    go(rerender, plain("garden"), "#040506");
    expect(img(layers(container)[1])).toHaveClass("scene-appear");
    expect(img(layers(container)[1]).style.animationDelay).toBe("-120ms");
  });

  it("changes at once with reduced motion", () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("reduced-motion") }));
    const { container, rerender } = show(scene("mountains", "day"));
    go(rerender, scene("mountains", "night"), "#040506", SOFT.night);
    expect(layers(container)).toHaveLength(1);
  });

  it("a sky and a theme of one colour have no picture", () => {
    for (const value of [plain("sky"), { ...plain("sky"), phase: "night" }, plain("garden"), plain("black", true)]) {
      const { container, unmount } = show(value);
      expect(container.querySelector("img, picture, [data-scene-soft]")).toBeNull();
      expect(container.querySelector("[data-glow]")).toBeInTheDocument();
      unmount();
    }
  });
});

describe("the page before React has drawn it", () => {
  const css = readFileSync("src/index.css", "utf8");
  it("shows the soft picture of a painted theme over its colour, as the backdrop will", () => {
    const rule = css.match(/body:has\(> #root:empty\) \{([^}]*)\}/)[1];
    expect(rule).toMatch(/background-color: var\(--sky-field, var\(--pp-canvas\)\);/);
    expect(rule).toMatch(/background-image: var\(--scene-soft, none\);/);
    expect(rule).toMatch(/background-position: 50% 100%;/);
    expect(rule).toMatch(/background-size: cover;/);
    // Of the screen, not of the still empty page.
    expect(rule).toMatch(/background-attachment: fixed;/);
  });
});
