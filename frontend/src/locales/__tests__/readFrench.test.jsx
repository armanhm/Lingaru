import { describe, expect, it } from "vitest";
import fr from "../fr.json";

// The namespaces the Read pages own. Their French speaks to the learner with
// "tu" and calls flashcards by the Flashcards page's own name.
const READ_NAMESPACES = ["reading", "lesson", "ourNotes", "news", "discover", "documents", "dictionary", "topics", "topic"];

function strings(value, path) {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}.${i}`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  }
  return [];
}

const readStrings = READ_NAMESPACES.flatMap((ns) => strings(fr[ns], ns));

describe("the Read pages' French", () => {
  it("has every Read namespace", () => {
    for (const ns of READ_NAMESPACES) expect(fr[ns], ns).toBeTypeOf("object");
  });

  it("says tu, never vous, votre or vos", () => {
    const formal = readStrings.filter(([, s]) => /(^|[^\p{L}])(vous|votre|vos)(?![\p{L}])/iu.test(s));
    expect(formal).toEqual([]);
  });

  it("asks with tu's imperative, not vous's (Pose, not Posez)", () => {
    const notVerbs = new Set(["chez", "assez", "nez"]);
    const formal = readStrings.filter(([, s]) =>
      (s.match(/\p{L}+ez(?![\p{L}])/giu) ?? []).some((w) => !notVerbs.has(w.toLowerCase())),
    );
    expect(formal).toEqual([]);
  });

  it("calls flashcards cartes mémoire, as the Flashcards page does", () => {
    expect(fr.practice.srs.title).toBe("Cartes mémoire");
    const other = readStrings.filter(([, s]) => /flashcard/i.test(s));
    expect(other).toEqual([]);
  });
});
