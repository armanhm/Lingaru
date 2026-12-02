import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// The motion classes in index.css, checked as text: jsdom does not run CSS
// animations, so these guard the rules that keep each end state visible.
const css = readFileSync("src/index.css", "utf8");

const block = (selector) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} is defined`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
};

describe("motion classes", () => {
  it("keeps a real line-through on a struck answer and only fades its colour in", () => {
    const rule = block(".motion-strike");
    expect(rule).toMatch(/text-decoration-line:\s*line-through/);
    expect(rule).toMatch(/\bbackwards\b/);
    expect(css).not.toMatch(/\.motion-strike::(after|before)/);
    expect(css).not.toMatch(/text-decoration-line:\s*none/);
    // Only the start is a keyframe: once it ends, or with no animation at
    // all, the answer shows its own strike.
    const start = css.indexOf("@keyframes motion-strike");
    const frames = css.slice(start, css.indexOf("@", start + 1));
    expect(frames).toMatch(/from\s*\{\s*text-decoration-color:\s*transparent;?\s*\}/);
    expect(frames).not.toMatch(/\bto\s*\{/);
  });

  it("does not hold the clip after the pen and unfold animations end", () => {
    expect(block(".motion-pen")).toMatch(/\bbackwards;/);
    expect(block(".motion-unfold")).toMatch(/\bbackwards;/);
  });
});
