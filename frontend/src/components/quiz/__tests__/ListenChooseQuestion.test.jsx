import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import i18n from "../../../i18n";
import ListenChooseQuestion from "../ListenChooseQuestion";

// No sound in tests: every Audio made is kept, with what it was asked to do.
const made = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.play = vi.fn(() => Promise.resolve());
    this.pause = vi.fn();
    made.push(this);
  }
}

const props = (generateTTS) => ({
  word: "la prune",
  options: ["la prune", "la poire", "la pomme", "le vélo"],
  correctAnswer: "la prune",
  onAnswer: vi.fn(),
  disabled: false,
  generateTTS,
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
  made.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ListenChooseQuestion", () => {
  it("plays the word on mount and pauses it when it goes", async () => {
    const generateTTS = vi.fn().mockResolvedValue({ data: { audio_url: "/media/tts-1.mp3" } });
    const { unmount } = render(<ListenChooseQuestion {...props(generateTTS)} />);
    await waitFor(() => expect(made).toHaveLength(1));
    expect(generateTTS).toHaveBeenCalledWith("la prune");
    expect(made[0].play).toHaveBeenCalled();
    unmount();
    expect(made[0].pause).toHaveBeenCalled();
  });

  // The chosen fill, not the sheet's: in the dark looks the sheet has the
  // colour of the glass. It wins over the solid fill used without blur too.
  it("the button wears the chosen fill while the word plays", async () => {
    const generateTTS = vi.fn().mockResolvedValue({ data: { audio_url: "/media/tts-1.mp3" } });
    const { getByRole } = render(<ListenChooseQuestion {...props(generateTTS)} />);
    const play = getByRole("button", { name: i18n.t("practice.quiz.listenChoose.play") });
    await waitFor(() => expect(play).toHaveClass("bg-(--item-chosen)!"));
    expect(play).toHaveClass("enabled:hover:bg-(--control-hover)");
    act(() => made[0].onended?.());
    await waitFor(() => expect(play).not.toHaveClass("bg-(--item-chosen)!"));
  });

  it("plays nothing when the sound arrives after it went", async () => {
    let arrive;
    const generateTTS = vi.fn(() => new Promise((resolve) => (arrive = resolve)));
    const { unmount } = render(<ListenChooseQuestion {...props(generateTTS)} />);
    unmount();
    arrive({ data: { audio_url: "/media/tts-1.mp3" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(made).toHaveLength(0);
  });

  it("keeps Play off while the word is on its way and playing", async () => {
    const generateTTS = vi.fn().mockResolvedValue({ data: { audio_url: "/media/tts-1.mp3" } });
    const { getByRole } = render(<ListenChooseQuestion {...props(generateTTS)} />);
    const button = getByRole("button", { name: "Play the word" });
    expect(button).toBeDisabled();
    await waitFor(() => expect(made).toHaveLength(1));
    act(() => made[0].onended());
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await waitFor(() => expect(made).toHaveLength(2));
  });
});
