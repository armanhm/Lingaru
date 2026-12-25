import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitChatMessage } from "./quizMarkdown.js";

const QUIZ = { questions: [{ question: "Q?", options: ["a", "b"], correct: 1 }] };
const fence = (body) => "```quiz\n" + body + "\n```";

describe("splitChatMessage", () => {
  it("gives no segment for an empty message", () => {
    for (const content of ["", null, undefined]) assert.deepEqual(splitChatMessage(content), []);
  });

  it("keeps a message without a quiz whole", () => {
    assert.deepEqual(splitChatMessage("Bonjour."), [{ type: "prose", content: "Bonjour." }]);
  });

  it("splits the prose before and after a quiz from it, in order", () => {
    const content = `Before\n${fence(JSON.stringify(QUIZ))}\nAfter`;
    assert.deepEqual(splitChatMessage(content), [
      { type: "prose", content: "Before\n" },
      { type: "quiz", data: QUIZ },
      { type: "prose", content: "\nAfter" },
    ]);
  });

  it("splits every quiz, also on a second call", () => {
    const content = fence(JSON.stringify(QUIZ)) + fence(JSON.stringify(QUIZ));
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(splitChatMessage(content).map((s) => s.type), ["quiz", "quiz"]);
    }
  });

  it("leaves a block that is no quiz in the text", () => {
    for (const body of ["not json", JSON.stringify({ questions: [] })]) {
      assert.deepEqual(splitChatMessage(fence(body)), [{ type: "prose", content: fence(body) }]);
    }
  });
});
