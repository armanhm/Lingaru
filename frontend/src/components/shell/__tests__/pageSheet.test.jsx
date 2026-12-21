import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync("src/index.css", "utf8");

// Every CSS rule body that styles the page sheet: the @utility and any
// selector naming .page-sheet (the fallbacks).
function pageSheetRules() {
  const rules = [];
  const utility = css.match(/@utility page-sheet \{([^}]*)\}/);
  if (utility) rules.push(utility[1]);
  for (const m of css.matchAll(/([^{}]*\.page-sheet[^{}]*)\{([^}]*)\}/g)) rules.push(m[2]);
  return rules;
}

// Any of these on the sheet would make it the containing block of the
// pages' fixed overlays, start a stacking context, or clip them.
const TRAPS = /backdrop-filter|overflow|z-index|isolation|transform|(^|[\s;])filter|contain|will-change|perspective/;

describe("page-sheet utility", () => {
  it("is a near-solid sheet with the glass edge and the panel radius", () => {
    const utility = css.match(/@utility page-sheet \{([^}]*)\}/);
    expect(utility).not.toBeNull();
    expect(utility[1]).toMatch(/background-color:\s*var\(--sheet-fill\)/);
    expect(utility[1]).toMatch(/border:\s*1px solid var\(--glass-edge\)/);
    expect(utility[1]).toMatch(/border-radius:\s*var\(--radius-panel\)/);
  });

  it("creates neither a containing block for fixed descendants nor a stacking context", () => {
    const rules = pageSheetRules();
    expect(rules.length).toBeGreaterThanOrEqual(3);
    for (const body of rules) expect(body).not.toMatch(TRAPS);
  });

  it("falls back to the solid card colour without blur or with reduce transparency", () => {
    const supports = css.match(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{[\s\S]*?\n {2}\}/);
    const reduced = css.match(/@media \(prefers-reduced-transparency: reduce\) \{[\s\S]*?\n {2}\}/);
    for (const block of [supports, reduced]) {
      expect(block[0]).toMatch(/\.page-sheet \{\s*background-color: var\(--pp-card\);\s*\}/);
    }
  });

  // Once on :root, and once more for a page in focus, where the menu is away
  // and only the safe area is left to clear.
  it("defines the menu clearance on :root, the safe area only under focus or with the menu away from the bottom", () => {
    // :root, the top and left positions, and focus.
    expect(css.match(/--menu-clearance:/g)).toHaveLength(4);
    expect(css).toMatch(/:root \{\s*--menu-clearance: calc\(5\.5rem \+ env\(safe-area-inset-bottom\)\);\s*--menu-clearance-left: 0px;\s*\}/);
    for (const selector of [':root\\[data-menu="top"\\]', ':root\\[data-menu="left"\\]', ':root\\[data-chrome="focus"\\]']) {
      expect(css).toMatch(new RegExp(`${selector} \\{\\s*--menu-clearance: env\\(safe-area-inset-bottom\\);`));
    }
  });
});
