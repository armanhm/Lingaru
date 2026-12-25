import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import client from "../client";
import { submitGrammarAnswer } from "../grammar";

beforeEach(() => vi.clearAllMocks());

describe("grammar api", () => {
  it("sends an answer without a verdict, and gives up after 15 seconds", () => {
    submitGrammarAnswer("9", 4, "reçois");
    expect(client.post).toHaveBeenCalledWith(
      "/grammar/sessions/9/answer/",
      { drill_item_id: 4, user_answer: "reçois" },
      { timeout: 15000 },
    );
  });
});
