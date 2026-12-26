import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

vi.mock("../../api/content", () => ({ getRandomWords: vi.fn() }));
vi.mock("../../api/gamification", () => ({ submitMiniGameScore: vi.fn() }));
vi.mock("../../api/progress", () => ({ saveGameMistakes: vi.fn() }));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));
const showToast = vi.fn();
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import { getRandomWords } from "../../api/content";
import { submitMiniGameScore } from "../../api/gamification";
import { saveGameMistakes } from "../../api/progress";
import { generateTTS } from "../../api/media";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";
import ListeningChallenge from "../ListeningChallenge";

// Made-up words.
const WORDS = [
  { id: 61, french: "l'école", english: "school" },
  { id: 62, french: "la gare", english: "station" },
  { id: 63, french: "le pont", english: "bridge" },
];
const NEW_WORDS = [
  { french: "la rivière", english: "river" },
  { french: "le jardin", english: "garden" },
  { french: "souvent", english: "often" },
];

// A stand-in for the browser's Audio: it records its source, play resolves
// at once, and the clip ends only when a test says so (onended).
const audios = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.play = vi.fn(() => Promise.resolve());
    this.pause = vi.fn();
    audios.push(this);
  }
}

function open() {
  return render(
    <MemoryRouter initialEntries={["/mini-games/listening-challenge"]}>
      <Routes>
        <Route path="/mini-games/listening-challenge" element={<ListeningChallenge />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const L = en.miniGames.listening;
const field = () => screen.getByRole("textbox", { name: L.fieldLabel });
const card = () => screen.getByRole("region", { name: L.prompt });
const results = (container) => container.querySelectorAll("[data-exercise-feedback]");

// The round is on and the first clip is playing.
async function start() {
  const view = open();
  await screen.findByRole("textbox", { name: L.fieldLabel });
  await waitFor(() => expect(audios).toHaveLength(1));
  return view;
}

// Types a guess and checks it with Enter in the field.
async function guess(user, text) {
  await user.type(field(), `${text}{Enter}`);
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  audios.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
  auth.user = {
    username: "camille",
    target_language: "fr",
    preferences: { match_pairs_count: 3, match_pairs_preview: 3, listening_challenge_rounds: 3 },
  };
  getRandomWords.mockResolvedValue(structuredClone(WORDS));
  generateTTS.mockResolvedValue({ data: { audio_url: "/media/w.mp3" } });
  submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 4 } });
  saveGameMistakes.mockResolvedValue({ data: { saved: 1 } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("ListeningChallenge", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/listening-challenge")).toEqual({
      element: "<Surface sky focus><ListeningChallenge /></Surface>",
      inGroup: false,
    });
  });

  it("plays the word when a round starts; the field takes focus", async () => {
    await start();
    expect(getRandomWords).toHaveBeenCalledWith(3, { singleWord: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.listening })).toBeInTheDocument();
    expect(generateTTS).toHaveBeenCalledWith("l'école", "fr");
    expect(audios[0].src).toBe("/media/w.mp3");
    expect(audios[0].play).toHaveBeenCalledTimes(1);
    expect(card()).toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute("lang", "fr");
    expect(field()).toHaveAttribute("autocomplete", "off");
    expect(field()).toHaveAttribute("spellcheck", "false");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
  });

  it("Listen plays again, and is aria-disabled while playing", async () => {
    const user = userEvent.setup();
    await start();
    const playing = screen.getByRole("button", { name: L.playing });
    expect(playing).toHaveAttribute("aria-disabled", "true");
    expect(playing).not.toBeDisabled();
    // While it plays, a press does nothing.
    await user.click(playing);
    expect(audios).toHaveLength(1);
    expect(playing).toHaveFocus();

    act(() => audios[0].onended());
    const listen = screen.getByRole("button", { name: L.listen });
    expect(listen).not.toHaveAttribute("aria-disabled");
    await user.click(listen);
    await waitFor(() => expect(audios).toHaveLength(2));
    expect(audios[1].src).toBe("/media/w.mp3");
    expect(audios[1].play).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: L.playing })).toHaveFocus();
  });

  it("counts the plays", async () => {
    const user = userEvent.setup();
    await start();
    expect(screen.getByText("Heard 1 time")).toBeInTheDocument();
    act(() => audios[0].onended());
    await user.click(screen.getByRole("button", { name: L.listen }));
    expect(await screen.findByText("Heard 2 times")).toBeInTheDocument();
  });

  it("a hint shows the first letter, then the first and last", async () => {
    const user = userEvent.setup();
    await start();
    await user.click(screen.getByRole("button", { name: "Hint, 2 left" }));
    const line = screen.getByText("é____", { exact: true });
    expect(line).toHaveAttribute("lang", "fr");
    expect(line.parentElement).toHaveTextContent("é____ (5 letters)");
    await user.click(screen.getByRole("button", { name: "Hint, 1 left" }));
    expect(screen.getByText("é___e", { exact: true }).parentElement).toHaveTextContent("é___e (5 letters)");
    // At most two: the button stays, focused, and gives no more.
    const none = screen.getByRole("button", { name: L.noHints });
    expect(none).toHaveAttribute("aria-disabled", "true");
    expect(none).toHaveFocus();
    await user.click(none);
    expect(screen.getByText("é___e", { exact: true })).toBeInTheDocument();
  });

  it("checks the word with or without its article", async () => {
    const user = userEvent.setup();
    const { container } = await start();
    await guess(user, "École");
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(within(card()).getByText("l'école")).toHaveAttribute("lang", "fr");
    expect(within(card()).getByText("It means school.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(card()).toHaveFocus();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();

    // With its article, the next word is right too.
    await user.keyboard("{Enter}");
    await waitFor(() => expect(field()).toHaveFocus());
    await guess(user, "La Gare");
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
  });

  it("a wrong word is struck through with the word beside it", async () => {
    const user = userEvent.setup();
    const { container } = await start();
    await guess(user, "étoile");
    const result = container.querySelector('[data-exercise-feedback="wrong"]');
    expect(result).not.toBeNull();
    expect(result.querySelector("del")).toHaveTextContent("étoile");
    expect(result).toHaveTextContent("l'école");
    expect(card()).toHaveFocus();
  });

  it("Enter continues once", async () => {
    const user = userEvent.setup();
    await start();
    await guess(user, "ecole");
    expect(card()).toHaveFocus();
    act(() => {
      fireEvent.keyDown(card(), { key: "Enter" });
      fireEvent.keyDown(card(), { key: "Enter" });
    });
    // The second word, not the third; its field has focus.
    await waitFor(() => expect(field()).toHaveFocus());
    await waitFor(() => expect(generateTTS).toHaveBeenLastCalledWith("la gare", "fr"));
    expect(generateTTS).not.toHaveBeenCalledWith("le pont", "fr");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(field()).toHaveValue("");
  });

  it("the next word stops the last word's clip", async () => {
    const user = userEvent.setup();
    await start();
    await guess(user, "ecole");
    expect(audios[0].pause).not.toHaveBeenCalled();
    act(() => fireEvent.keyDown(card(), { key: "Enter" }));
    await waitFor(() => expect(audios).toHaveLength(2));
    expect(audios[0].pause).toHaveBeenCalled();
    expect(audios[1].pause).not.toHaveBeenCalled();
  });

  it("one check however fast Enter is pressed", async () => {
    const user = userEvent.setup();
    const { container } = await start();
    await user.type(field(), "ecole");
    const form = field().closest("form");
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(results(container)).toHaveLength(1);
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("leaving stops the sound", async () => {
    const first = await start();
    first.unmount();
    expect(audios[0].pause).toHaveBeenCalled();

    // A speech answer that comes after leaving plays nothing.
    let answer;
    generateTTS.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const second = open();
    await screen.findByRole("textbox", { name: L.fieldLabel });
    await waitFor(() => expect(answer).toBeTypeOf("function"));
    second.unmount();
    await act(async () => answer({ data: { audio_url: "/media/w.mp3" } }));
    expect(audios).toHaveLength(1);
  });

  it("a word right but for its accents is mostly right: amber, the accent to mind, counted as right", async () => {
    const user = userEvent.setup();
    const { container } = await start();
    await guess(user, "ecole");
    const result = container.querySelector('[data-exercise-feedback="mostly"]');
    expect(result).not.toBeNull();
    expect(within(result).getByText(en.exercise.feedback.mostly)).toHaveClass("text-warn");
    expect(within(result).getByText("l'école")).toHaveClass("text-warn");
    expect(within(result).getByText("l'école")).toHaveAttribute("lang", "fr");
    expect(result).toHaveTextContent("Mind the accent: é. You wrote ecole.");
    expect(within(result).getByText("ecole")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Mostly right. l'école. Mind the accent: é. You wrote ecole. It means school.",
    );
    expect(result.querySelector(".text-err, del")).toBeNull();

    await user.keyboard("{Enter}");
    await waitFor(() => expect(field()).toHaveFocus());
    await guess(user, "la gare");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(field()).toHaveFocus());
    await guess(user, "x");
    await user.click(screen.getByRole("button", { name: en.miniGames.seeResults }));

    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledWith("listening_challenge", 2, 3);
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items[0].querySelector('[data-result="mostly"]')).toHaveClass("text-warn");
    expect(within(items[0]).getByText(en.exercise.feedback.mostly)).toHaveClass("text-warn");
    expect(items[0]).toHaveTextContent("You wrote ecole");
    expect(items[1].querySelector('[data-result="right"]')).toHaveClass("text-ok");
    expect(items[1]).not.toHaveTextContent(en.exercise.feedback.mostly);
    // Mostly right counts as right: only the wrong word goes to the journal.
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("listening_challenge", [
      { vocabulary_id: 63, prompt: "bridge", user_answer: "x", correct_answer: "pont", mistake_type: "spelling" },
    ]);
  });

  it("ends with each word, the guess and the hints used", async () => {
    const user = userEvent.setup();
    await start();
    await guess(user, "école");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(field()).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Hint, 2 left" }));
    await guess(user, "garage");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(field()).toHaveFocus());
    await guess(user, "pont");
    await user.click(screen.getByRole("button", { name: en.miniGames.seeResults }));

    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("listening_challenge", 2, 3);
    expect(await within(end).findByText("+4 XP earned")).toBeInTheDocument();
    expect(end).toHaveFocus();
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("l'école")).toHaveAttribute("lang", "fr");
    expect(items[0]).toHaveTextContent("school");
    expect(items[0]).toHaveTextContent(en.exercise.feedback.right);
    expect(items[0]).not.toHaveTextContent("You wrote");
    expect(items[1]).toHaveTextContent("la gare");
    expect(items[1]).toHaveTextContent(en.exercise.feedback.wrong);
    expect(items[1]).toHaveTextContent("You wrote garage");
    expect(within(items[1]).getByText("garage")).toHaveAttribute("lang", "fr");
    expect(items[1]).toHaveTextContent("1 hint used");
    expect(items[2]).not.toHaveTextContent("hint");
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("listening_challenge", [
      { vocabulary_id: 62, prompt: "station", user_answer: "garage", correct_answer: "gare", mistake_type: "spelling" },
    ]);
  });

  it("every word right sends no mistakes; a save that fails keeps the end", async () => {
    const user = userEvent.setup();
    await start();
    for (const word of ["école", "gare"]) {
      await guess(user, word);
      await user.keyboard("{Enter}");
      await waitFor(() => expect(field()).toHaveFocus());
    }
    await guess(user, "pont");
    await user.click(screen.getByRole("button", { name: en.miniGames.seeResults }));
    await screen.findByText("3 of 3 right");
    expect(saveGameMistakes).not.toHaveBeenCalled();

    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await screen.findByRole("textbox", { name: L.fieldLabel });
    for (const word of ["x", "y"]) {
      await guess(user, word);
      await user.keyboard("{Enter}");
      await waitFor(() => expect(field()).toHaveFocus());
    }
    await guess(user, "z");
    await user.click(screen.getByRole("button", { name: en.miniGames.seeResults }));
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("0 of 3 right")).toBeInTheDocument();
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error"));
    expect(showToast).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
  });

  it("Again starts a new round in place", async () => {
    const user = userEvent.setup();
    await start();
    for (const word of ["ecole", "x", "y"]) {
      await waitFor(() => expect(field()).toHaveFocus());
      await guess(user, word);
      await user.keyboard("{Enter}");
    }
    await screen.findByRole("region", { name: en.exercise.end.title });
    getRandomWords.mockResolvedValueOnce(structuredClone(NEW_WORDS));
    const played = audios.length;
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await waitFor(() => expect(field()).toHaveFocus());
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(generateTTS).toHaveBeenLastCalledWith("la rivière", "fr"));
    await waitFor(() => expect(audios).toHaveLength(played + 1));
    expect(audios.at(-1).play).toHaveBeenCalled();
    expect(card()).not.toHaveFocus();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.listening)).toEqual(keyPaths(en.miniGames.listening));
    expect(JSON.stringify(fr.miniGames.listening)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    expect(await screen.findByRole("textbox", { name: fr.miniGames.listening.fieldLabel })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: fr.miniGames.listening.prompt })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: fr.miniGames.listening.playing })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.miniGames.listening.check })).toBeInTheDocument();
  });
});
