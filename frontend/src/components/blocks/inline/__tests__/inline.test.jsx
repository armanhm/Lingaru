import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

/*
 * The chat's game widgets, one answer each. The vocabulary, the speech
 * service and the clock are stand-ins; the words are made up.
 */

const content = vi.hoisted(() => ({ list: [] }));
const media = vi.hoisted(() => ({ generateTTS: vi.fn() }));

vi.mock("../../../../api/content", async (importActual) => ({
  ...(await importActual()),
  getRandomVocabulary: vi.fn(() => Promise.resolve({ data: content.list })),
}));
vi.mock("../../../../api/media", () => media);
vi.mock("../../../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { target_language: "fr" } }),
}));

import WordScrambleInline from "../WordScrambleInline";
import MissingLetterInline from "../MissingLetterInline";
import MatchPairsInline from "../MatchPairsInline";
import SpeedRoundInline from "../SpeedRoundInline";
import ListeningChallengeInline from "../ListeningChallengeInline";
import GenderSnapInline from "../GenderSnapInline";

const WORDS = [
  { id: 1, french: "la gare", english: "station", gender: "f" },
  { id: 2, french: "le pont", english: "bridge", gender: "m" },
  { id: 3, french: "la rue", english: "street", gender: "f" },
  { id: 4, french: "le port", english: "harbour", gender: "m" },
];

const draw = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  media.generateTTS.mockReset();
  media.generateTTS.mockResolvedValue({ data: { audio_url: "/media/gare.mp3" } });
  vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("chat game widgets", () => {
  it("word scramble inline: spelling the word is right", async () => {
    content.list = [{ ...WORDS[0], french: "gare" }];
    const user = userEvent.setup();
    draw(<WordScrambleInline />);
    await screen.findByText("station");
    for (const letter of "gare") {
      const tile = screen
        .getAllByRole("button", { name: letter.toUpperCase() })
        .find((b) => !b.disabled);
      await user.click(tile);
    }
    expect(await screen.findByText(/Well done/)).toBeTruthy();
  });

  it("missing letter inline: the right letter is right", async () => {
    content.list = [{ ...WORDS[1], french: "le pont" }];
    const user = userEvent.setup();
    draw(<MissingLetterInline />);
    // "pont" with Math.random 0.99: the last letter is blanked
    const input = await screen.findByRole("textbox");
    await user.type(input, "T");
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText(/Well done/)).toBeTruthy();
  });

  it("match pairs inline: a pair stays matched", async () => {
    content.list = WORDS;
    const user = userEvent.setup();
    draw(<MatchPairsInline />);
    await screen.findByRole("button", { name: "la gare" });
    await user.click(screen.getByRole("button", { name: "la gare" }));
    await user.click(screen.getByRole("button", { name: "station" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "la gare" }).disabled).toBe(true));
    expect(screen.getByRole("button", { name: "station" }).disabled).toBe(true);
  });

  it("match pairs inline: the counter counts pairs, not cards", async () => {
    content.list = WORDS;
    const user = userEvent.setup();
    draw(<MatchPairsInline />);
    await screen.findByRole("button", { name: "la gare" });
    expect(screen.getByText("0/4 pairs")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "la gare" }));
    await user.click(screen.getByRole("button", { name: "station" }));
    expect(await screen.findByText("1/4 pairs")).toBeTruthy();
  });

  it("speed round inline: answering the shown translation is judged", async () => {
    content.list = WORDS;
    const user = userEvent.setup();
    draw(<SpeedRoundInline />);
    await screen.findByText("Is this the right translation?");
    // random 0.99: not a wrong translation, so the shown one is the real one
    await user.click(screen.getByRole("button", { name: "True" }));
    expect(await screen.findByText("Right answer!")).toBeTruthy();
  });

  it("listening inline: the word without its article is right", async () => {
    content.list = [{ ...WORDS[0], french: "l'école", english: "school" }];
    const user = userEvent.setup();
    draw(<ListeningChallengeInline />);
    const input = await screen.findByPlaceholderText(/Type the word/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Replay" }).disabled).toBe(false));
    await user.type(input, "ecole");
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("You heard it perfectly!")).toBeTruthy();
  });

  it("gender snap inline: the right article is right", async () => {
    content.list = [WORDS[0]];
    const user = userEvent.setup();
    draw(<GenderSnapInline />);
    await screen.findByText("gare");
    await user.click(screen.getByRole("button", { name: "la" }));
    expect(await screen.findByText(/Well done/)).toBeTruthy();
  });
});
