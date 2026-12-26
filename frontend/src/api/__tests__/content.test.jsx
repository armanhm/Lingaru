import { describe, it, expect, vi } from "vitest";
import client from "../client";
import { getRandomWords } from "../content";

vi.mock("../client", () => ({ default: { get: vi.fn() } }));

const WORD = { french: "le pain", english: "bread" };

describe("getRandomWords", () => {
  it("gives the words themselves", async () => {
    client.get.mockResolvedValue({ data: [WORD] });
    await expect(getRandomWords(1)).resolves.toEqual([WORD]);
  });

  it("asks for the words of a game", async () => {
    client.get.mockResolvedValue({ data: [] });
    await getRandomWords(5, { singleWord: true, gendered: true });
    expect(client.get).toHaveBeenLastCalledWith("/content/vocabulary/random/", {
      params: { count: 5, single_word: true, gendered: true },
    });
  });
});
