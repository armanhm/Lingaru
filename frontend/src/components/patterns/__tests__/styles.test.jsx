import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { GLASS_FOCUS } from "../../ui";
import * as exercise from "../exercise";
import * as reading from "../reading";
import * as library from "../library";
import * as chat from "../chat";
import * as settings from "../settings";

// The five patterns name and place their shared classes one way, so a page
// copied from one pilot reads like a page copied from another.
const PATTERNS = { exercise, reading, library, chat, settings };
const dir = "src/components/patterns";

describe("the patterns' shared classes", () => {
  // MAX_ANSWERS is a limit, not classes: it keeps its own name.
  it("live in styles.js in every pattern, exported as <PATTERN>_<NAME>", () => {
    for (const [name, barrel] of Object.entries(PATTERNS)) {
      expect(existsSync(`${dir}/${name}/styles.js`), name).toBe(true);
      const constants = Object.keys(barrel).filter((key) => !/^[a-z]/.test(key) && !/^[A-Z][a-z]/.test(key) && key !== "MAX_ANSWERS");
      expect(constants.length, name).toBeGreaterThan(0);
      for (const key of constants) expect(key, name).toMatch(new RegExp(`^${name.toUpperCase()}_[A-Z_]+$`));
    }
    expect(Object.keys(exercise)).toEqual(expect.arrayContaining(["EXERCISE_PAGE", "EXERCISE_ACTION", "MAX_ANSWERS"]));
  });

  it("use the one glass focus ring, defined once in components/ui", () => {
    expect(GLASS_FOCUS).toContain("focus-visible:ring-offset-canvas");
    for (const name of Object.keys(PATTERNS)) {
      for (const file of readdirSync(`${dir}/${name}`).filter((f) => /\.jsx?$/.test(f))) {
        const source = readFileSync(`${dir}/${name}/${file}`, "utf8");
        expect(source, `${name}/${file}`).not.toMatch(/(^|[\s"])focus-visible:ring-offset-canvas/);
      }
    }
  });

  it("no component file exports a constant (react-refresh)", () => {
    for (const name of Object.keys(PATTERNS)) {
      for (const file of readdirSync(`${dir}/${name}`).filter((f) => f.endsWith(".jsx"))) {
        const source = readFileSync(`${dir}/${name}/${file}`, "utf8");
        expect(source, `${name}/${file}`).not.toMatch(/^export const [A-Z_]+ =/m);
      }
    }
  });
});
