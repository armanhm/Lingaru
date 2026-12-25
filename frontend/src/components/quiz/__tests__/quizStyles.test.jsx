import { describe, it, expect } from "vitest";
import { QUIZ_TILE_STATE } from "../quizStyles";

describe("the states of a quiz tile", () => {
  it("a chosen one has the chosen fill and bold text, and no hover of its own", () => {
    expect(QUIZ_TILE_STATE.chosen.split(" ")).toEqual(
      expect.arrayContaining(["bg-(--item-chosen)!", "font-bold", "text-fg"]),
    );
    expect(QUIZ_TILE_STATE.chosen).not.toContain("hover:");
  });

  it("an open one answers to the pointer", () => {
    expect(QUIZ_TILE_STATE.open).toContain("enabled:hover:bg-(--control-hover)");
  });
});
