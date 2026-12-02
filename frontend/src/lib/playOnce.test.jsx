import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { playOnce } from "./playOnce";

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("playOnce", () => {
  it("plays the first time for an id, then not again for the same id", () => {
    expect(playOnce("today-steps", 7)).toBe(true);
    expect(playOnce("today-steps", 7)).toBe(false);
    expect(playOnce("today-steps", "7")).toBe(false);
  });

  it("plays again for a new id, and keeps one key per name", () => {
    expect(playOnce("today-steps", 7)).toBe(true);
    expect(playOnce("today-steps", 8)).toBe(true);
    expect(playOnce("today-steps", 8)).toBe(false);
    expect(playOnce("review-steps", 8)).toBe(true);
    expect(localStorage.length).toBe(2);
    expect(localStorage.getItem("lingaru-played:today-steps")).toBe("8");
  });

  it("plays, without throwing, when storage refuses to save", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(playOnce("today-steps", 7)).toBe(true);
    expect(playOnce("today-steps", 7)).toBe(true);
  });

  it("plays, without throwing, when storage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(playOnce("today-steps", 7)).toBe(true);
  });
});
