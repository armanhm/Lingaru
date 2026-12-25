import { describe, it, expect, vi } from "vitest";
import { normalizeVocabResponse } from "../content";

vi.mock("../client", () => ({ default: {} }));

const WORD = { french: "le pain", english: "bread" };

describe("normalizeVocabResponse", () => {
  it("wraps a single word", () => {
    expect(normalizeVocabResponse(WORD)).toEqual([WORD]);
  });

  it("passes a list through and unwraps a paginated answer", () => {
    expect(normalizeVocabResponse([WORD])).toEqual([WORD]);
    expect(normalizeVocabResponse({ results: [WORD] })).toEqual([WORD]);
  });

  it("gives an empty list for anything else", () => {
    for (const data of [undefined, null, "", "text", 0, {}, { results: "x" }]) {
      expect(normalizeVocabResponse(data)).toEqual([]);
    }
  });
});
