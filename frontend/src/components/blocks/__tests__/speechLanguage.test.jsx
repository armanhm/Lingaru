import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import AudioBlock from "../AudioBlock";
import ConjugationTableBlock from "../ConjugationTableBlock";
import { generateTTS } from "../../../api/media";

vi.mock("../../../api/media", () => ({ generateTTS: vi.fn() }));

beforeEach(() => {
  generateTTS.mockReset();
  generateTTS.mockRejectedValue(new Error("no audio in tests"));
});

// Without a language the server speaks the learner's target language.
const asked = async (ui) => {
  render(ui);
  await userEvent.click(screen.getByRole("button"));
  return generateTTS.mock.calls[0];
};

describe("speech language in chat blocks", () => {
  it("leaves an English learner's conjugation table to the server's language", async () => {
    const block = { verb: "be", tense: "Present", rows: [{ pronoun: "I", form: "am" }] };
    expect(await asked(<ConjugationTableBlock block={block} />)).toEqual(["I am", undefined]);
  });

  it.each([
    [undefined, undefined],
    ["en", "en"],
    ["fr", "fr"],
    ["en-US", undefined],
    ["french", undefined],
  ])("an audio block with lang %s asks for %s", async (lang, sent) => {
    expect(await asked(<AudioBlock block={{ text: "Hello", lang }} />)).toEqual(["Hello", sent]);
  });
});
