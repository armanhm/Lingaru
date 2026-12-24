import { describe, it, expect } from "vitest";
import { countWords, wordStatus } from "../wordCount";

describe("countWords", () => {
  // The same cases as the backend's test_count_words_rule.
  it.each([
    ["l'école est là", 3],
    ["c'est-à-dire", 1],
    ["Bonjour ! « Salut » ?", 2],
    ["   ", 0],
    ["?? !!", 0],
    ["3 pommes", 2],
    ["_ un\n\ndeux", 2],
  ])("counts %j as %i", (text, words) => {
    expect(countWords(text)).toBe(words);
  });

  it("splits on the server's whitespace, not the browser's", () => {
    expect(countWords("un\u00a0deux\u202ftrois\u0085quatre\u001ccinq")).toBe(5);
    expect(countWords("un\ufeffdeux")).toBe(1);
    expect(countWords("")).toBe(0);
  });
});

describe("wordStatus", () => {
  it.each([
    [0, { kind: "under", n: 60 }],
    [59, { kind: "under", n: 1 }],
    [60, { kind: "within", n: 0 }],
    [120, { kind: "within", n: 0 }],
    [121, { kind: "over", n: 1 }],
  ])("%i words in 60 to 120", (count, status) => {
    expect(wordStatus(count, 60, 120)).toEqual(status);
  });
});
