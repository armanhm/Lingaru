import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
// answer() can be made to refuse, as useMiniGame does for a second answer to
// one word, to show the page draws a result only when answer() takes it.
const refuse = vi.hoisted(() => ({ on: false }));
vi.mock("../../components/games", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useMiniGame: (options) => {
      const game = real.useMiniGame(options);
      return refuse.on ? { ...game, answer: () => false } : game;
    },
  };
});

import { getRandomWords } from "../../api/content";
import { submitMiniGameScore } from "../../api/gamification";
import { saveGameMistakes } from "../../api/progress";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";
import MissingLetter from "../MissingLetter";

// Made-up words. With Math.random fixed at 0.99 the first letters after the
// first are the blanks: "gare" g_re, "pont" p_nt, "doucement" d___ement.
const WORDS = [
  { id: 21, french: "la gare", english: "station" },
  { id: 22, french: "le pont", english: "bridge" },
  { id: 23, french: "doucement", english: "gently" },
];

function open() {
  return render(
    <MemoryRouter initialEntries={["/mini-games/missing-letter"]}>
      <Routes>
        <Route path="/mini-games/missing-letter" element={<MissingLetter />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const blanks = () => screen.getAllByRole("textbox");
const lives = (count) => i18n.t("miniGames.missingLetter.lives", { count, max: 3 });

// Every word right.
async function playRound(user) {
  await screen.findByRole("region", { name: "station" });
  await user.keyboard("a");
  await screen.findByText(en.exercise.feedback.right);
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: "bridge" });
  await user.keyboard("o");
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: "gently" });
  await user.keyboard("ouc");
  await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  refuse.on = false;
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  auth.user = {
    username: "camille",
    target_language: "fr",
    preferences: { word_scramble_rounds: 3, word_scramble_timer: 30, missing_letter_rounds: 3 },
  };
  getRandomWords.mockResolvedValue(structuredClone(WORDS));
  submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 6 } });
  saveGameMistakes.mockResolvedValue({ data: { saved: 1 } });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("MissingLetter", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/missing-letter")).toEqual({
      element: "<Surface sky focus><MissingLetter /></Surface>",
      inGroup: false,
    });
  });

  it("shows the English word and the French word with its blanks as letter fields", async () => {
    open();
    const card = await screen.findByRole("region", { name: "station" });
    expect(getRandomWords).toHaveBeenCalledWith(3, { singleWord: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.missingLetter })).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/mini-games");
    expect(within(card).getByText(en.miniGames.missingLetter.prompt)).toBeInTheDocument();
    expect(within(card).getByText(lives(3))).toBeInTheDocument();

    const fields = blanks();
    expect(fields).toHaveLength(1);
    const [blank] = fields;
    expect(blank).toHaveAccessibleName("Letter 2 of 4");
    expect(blank).toHaveAttribute("maxlength", "1");
    expect(blank).toHaveAttribute("lang", "fr");
    expect(blank).toHaveAttribute("autocomplete", "off");
    expect(blank).toHaveAttribute("autocapitalize", "off");
    expect(blank).toHaveAttribute("spellcheck", "false");
    expect(blank).toHaveFocus();
    // The kept letters, as text, in French.
    for (const letter of ["g", "r", "e"]) expect(within(card).getByText(letter).closest("[lang]")).toHaveAttribute("lang", "fr");
  });

  it("a phone can type: each blank is a field, typing moves on, Backspace in an empty blank goes back", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    await screen.findByRole("region", { name: "gently" });
    const fields = blanks();
    expect(fields.map((f) => f.getAttribute("aria-label"))).toEqual([
      "Letter 2 of 9",
      "Letter 3 of 9",
      "Letter 4 of 9",
    ]);
    expect(fields[0]).toHaveFocus();
    // Each blank's edge keeps 3:1 against the card (GAME_EDGE, gated in the token tests).
    for (const field of fields) expect(field).toHaveClass("border-fg/50", "dark:border-fg/40");
    await user.keyboard("o");
    expect(fields[0]).toHaveValue("o");
    expect(fields[1]).toHaveFocus();
    // Backspace in an empty blank clears the one before and goes there.
    await user.keyboard("{Backspace}");
    expect(fields[0]).toHaveFocus();
    expect(fields[0]).toHaveValue("");
    await user.keyboard("o");
    expect(fields[0]).toHaveValue("o");
    expect(fields[1]).toHaveFocus();
    await user.keyboard("u");
    expect(fields[2]).toHaveFocus();
    expect(screen.queryByText(en.exercise.feedback.right)).toBeNull();
    await user.keyboard("C");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("focusing a filled blank selects its letter; typing into it replaces the letter and moves on", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    await screen.findByRole("region", { name: "gently" });
    const fields = blanks();
    await user.keyboard("x");
    expect(fields[1]).toHaveFocus();
    act(() => fields[0].focus());
    // Selected, so a phone's keyboard types over it.
    expect([fields[0].selectionStart, fields[0].selectionEnd]).toEqual([0, 1]);
    await user.keyboard("o");
    expect(fields[0]).toHaveValue("o");
    expect(fields[1]).toHaveFocus();
    // A click that focuses it keeps the selection too (mouseup does not undo it).
    await user.click(fields[0]);
    await user.keyboard("O");
    expect(fields[0]).toHaveValue("O");
    expect(fields[1]).toHaveFocus();
    // With the caret after the letter (nothing selected) a keyboard's letter
    // still replaces it.
    act(() => {
      fields[0].focus();
      fields[0].setSelectionRange(1, 1);
    });
    await user.keyboard("o");
    expect(fields[0]).toHaveValue("o");
    expect(fields[1]).toHaveFocus();
    await user.keyboard("uc");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("a letter typed once focus has left the blanks goes into the first empty one", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    await screen.findByRole("region", { name: "gently" });
    const fields = blanks();
    await user.keyboard("o");
    // Escape in a blank only blurs it.
    await user.keyboard("{Escape}");
    expect(document.body).toHaveFocus();
    await user.keyboard("u");
    expect(fields[1]).toHaveValue("u");
    expect(fields[2]).toHaveFocus();
    await user.keyboard("{Escape}");
    await user.keyboard("É");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
  });

  it("an accent typed with a dead key (a composition) fills the blank once it is done", async () => {
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    await screen.findByRole("region", { name: "gently" });
    const fields = blanks();
    // The dead key shows its mark in the field and nothing moves on yet.
    fireEvent.compositionStart(fields[0]);
    fireEvent.input(fields[0], { target: { value: "\u00b4" }, isComposing: true });
    expect(fields[0]).toHaveValue("\u00b4");
    expect(fields[0]).toHaveFocus();
    // The letter that follows is the composition's, not a letter typed over the mark.
    const next = fireEvent.keyDown(fields[0], { key: "e", isComposing: true });
    expect(next).toBe(true);
    fireEvent.input(fields[0], { target: { value: "\u00e9" }, isComposing: true });
    expect(fields[1]).not.toHaveFocus();
    fireEvent.compositionEnd(fields[0], { data: "\u00e9" });
    expect(fields[0]).toHaveValue("\u00e9");
    expect(fields[1]).toHaveFocus();
  });

  it("a space is not a letter: an empty blank stays empty and a filled one keeps its letter", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    await screen.findByRole("region", { name: "gently" });
    const fields = blanks();
    await user.keyboard(" ");
    expect(fields[0]).toHaveValue("");
    expect(fields[0]).toHaveFocus();
    // A phone's keyboard sends the space as input, with no key to read.
    fireEvent.change(fields[0], { target: { value: " " } });
    expect(fields[0]).toHaveValue("");
    expect(fields[0]).toHaveFocus();
    await user.keyboard("o");
    act(() => fields[0].focus());
    await user.keyboard(" ");
    expect(fields[0]).toHaveValue("o");
    expect(fields[0]).toHaveFocus();
    await user.click(fields[1]);
    await user.keyboard("uc");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  // The card's row is 254 px wide at 320 px (jsdom has no layout: the width
  // is given). The given letters and the blanks are one row of equal cells,
  // sized as Word scramble's circles (tileLayout).
  const atWidth = (px) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
  const cells = (word) => [...word.children];

  it("a short word sits on one line, its letters and blanks the same size", async () => {
    atWidth(254);
    getRandomWords.mockResolvedValue([{ french: "le jardin", english: "garden" }, ...WORDS.slice(0, 2)]);
    const { container } = open();
    await screen.findByRole("region", { name: "garden" });
    const word = container.querySelector("[data-word]");
    expect(word).toHaveAttribute("data-lines", "1");
    expect(word).toHaveClass("flex", "flex-wrap", "justify-center");
    const widths = cells(word).map((c) => c.style.width);
    expect(new Set(widths).size).toBe(1);
    expect(parseFloat(widths[0])).toBeGreaterThanOrEqual(28);
    expect(word.style.width).toBe(`${6 * parseFloat(widths[0]) + 5 * parseFloat(word.style.gap)}px`);
    // A blank's letter is never smaller than 16 px, so a phone does not zoom in on it.
    for (const field of blanks()) expect(parseFloat(field.style.fontSize)).toBeGreaterThanOrEqual(16);
  });

  it("travailler splits into two balanced lines of 5 at 320 px, and typing still moves on", async () => {
    const user = userEvent.setup();
    atWidth(254);
    getRandomWords.mockResolvedValue([{ french: "travailler", english: "to work" }, ...WORDS.slice(0, 2)]);
    const { container } = open();
    await screen.findByRole("region", { name: "to work" });
    const word = container.querySelector("[data-word]");
    expect(word).toHaveAttribute("data-lines", "2");
    expect(word.style.width).toBe(`${5 * 44 + 4 * 8}px`);
    for (const cell of cells(word)) expect(cell.style.width).toBe("44px");
    const fields = blanks();
    expect(fields[0]).toHaveFocus();
    await user.keyboard("z");
    expect(fields[1]).toHaveFocus();
  });

  it("filling every blank checks the word: Right, focus on the card", async () => {
    const user = userEvent.setup();
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    await user.keyboard("a");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(card).toHaveFocus();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    // The blank is now its letter, right.
    const word = container.querySelector("[data-word]");
    expect(within(word).getByText("a")).toHaveClass("text-ok");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(within(card).getByText(lives(3))).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: i18n.t("reading.listen", { text: "la gare" }) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.miniGames.missingLetter.next })).toBeInTheDocument();
  });

  it("a wrong letter costs a life and shows the word", async () => {
    const user = userEvent.setup();
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    await user.keyboard("x");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(card).toHaveFocus();
    expect(within(card).getByText(lives(2))).toBeInTheDocument();
    expect(lives(2)).toBe("2 of 3 lives");
    // In the word: the wrong letter struck, the right one beside it.
    const word = container.querySelector("[data-word]");
    expect(within(word).getByText("x").closest("del")).not.toBeNull();
    expect(within(word).getByText("a").closest("ins")).not.toBeNull();
    // In the feedback: what was typed, and the word.
    expect(screen.getByText("gxre").closest("del")).not.toBeNull();
    expect(screen.getByText("la gare").closest("ins")).not.toBeNull();
  });

  it("a letter right but for its accent is mostly right: amber, no life lost, counted as right", async () => {
    const user = userEvent.setup();
    // "hôpital" with its blanks at 2 and 3: o (for ô) and p.
    getRandomWords.mockResolvedValue([{ french: "l'hôpital", english: "hospital" }, WORDS[0], WORDS[1]]);
    const { container } = open();
    const card = await screen.findByRole("region", { name: "hospital" });
    await user.keyboard("op");
    const result = container.querySelector('[data-exercise-feedback="mostly"]');
    expect(result).not.toBeNull();
    expect(card).toHaveFocus();
    expect(within(result).getByText(en.exercise.feedback.mostly)).toHaveClass("text-warn");
    expect(within(result).getByText("l'hôpital")).toHaveClass("text-warn");
    expect(result).toHaveTextContent("Mind the accent: ô. You wrote hopital.");
    expect(screen.getByRole("status")).toHaveTextContent("Mostly right. l'hôpital. Mind the accent: ô. You wrote hopital");
    expect(within(card).getByText(lives(3))).toBeInTheDocument();
    // In the word: the letter typed above the right one in amber, never the error red.
    const cell = container.querySelector('[data-word] [data-letter="accent"]');
    expect(within(cell).getByText("o").closest("del")).toHaveClass("text-fg-2");
    expect(within(cell).getByText("ô").closest("ins")).toHaveClass("text-warn");
    expect(container.querySelector("[data-word] .text-err")).toBeNull();
    // The p typed is right.
    expect(within(container.querySelector("[data-word]")).getByText("p")).toHaveClass("text-ok");

    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("a");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.keyboard("o");
    await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("3 of 3 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledWith("missing_letter", 3, 3);
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items[0].querySelector('[data-result="mostly"]')).toHaveClass("text-warn");
    expect(within(items[0]).getByText(en.exercise.feedback.mostly)).toBeInTheDocument();
    expect(items[1].querySelector('[data-result="right"]')).toHaveClass("text-ok");
    expect(items[1]).toHaveTextContent(en.exercise.feedback.right);
  });

  it("Enter continues once; out of lives the game ends", async () => {
    const user = userEvent.setup();
    auth.user.preferences.missing_letter_rounds = 5;
    getRandomWords.mockResolvedValue([
      ...WORDS,
      { french: "la tarte", english: "tart" },
      { french: "le marché", english: "market" },
    ]);
    open();
    await screen.findByRole("region", { name: "station" });
    expect(getRandomWords).toHaveBeenCalledWith(5, { singleWord: true });
    await user.keyboard("x");
    await screen.findByText(en.exercise.feedback.wrong);
    await user.keyboard("{Enter}{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    expect(screen.queryByRole("region", { name: "gently" })).toBeNull();
    await user.keyboard("x");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("xxx");
    expect(await screen.findByText(lives(0))).toBeInTheDocument();
    // No lives left: Next ends the game.
    expect(screen.getByRole("button", { name: en.miniGames.seeResults })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(end).toHaveFocus();
    expect(within(end).getByText("0 of 3 right")).toBeInTheDocument();
    expect(within(end).getByText(lives(0))).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("missing_letter", 0, 5);
  });

  it("out of lives, the round's wrong words go to the mistake journal once", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("x");
    await screen.findByText(en.exercise.feedback.wrong);
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.click(screen.getByRole("button", { name: en.miniGames.missingLetter.skip }));
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("oxc");
    await screen.findByText(lives(0));
    expect(saveGameMistakes).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: en.exercise.end.title });
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("missing_letter", [
      { vocabulary_id: 21, prompt: "station", user_answer: "gxre", correct_answer: "gare", mistake_type: "spelling" },
      { vocabulary_id: 22, prompt: "bridge", user_answer: "", correct_answer: "pont", mistake_type: "spelling" },
      { vocabulary_id: 23, prompt: "gently", user_answer: "doxcement", correct_answer: "doucement", mistake_type: "spelling" },
    ]);
  });

  it("a mistake save that fails keeps the end as it is", async () => {
    const user = userEvent.setup();
    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("x");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.keyboard("o");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("ouc");
    await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(await within(end).findByText("+6 XP earned")).toBeInTheDocument();
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error");
  });

  it("Skip costs a life; Clear empties the blanks", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([WORDS[2], WORDS[0], WORDS[1]]);
    open();
    const card = await screen.findByRole("region", { name: "gently" });
    await user.keyboard("ou");
    await user.click(screen.getByRole("button", { name: en.miniGames.missingLetter.clear }));
    for (const field of blanks()) expect(field).toHaveValue("");
    expect(blanks()[0]).toHaveFocus();

    await user.click(screen.getByRole("button", { name: en.miniGames.missingLetter.skip }));
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByText(en.miniGames.skipped)).toBeInTheDocument();
    // Nothing given: said in words, not struck through and not tagged French.
    const none = screen.getByText(en.exercise.feedback.noAnswer);
    expect(none.closest("del")).toBeNull();
    expect(none.closest('[lang="fr"]')).toBeNull();
    expect(within(card).getByText(lives(2))).toBeInTheDocument();
    expect(card).toHaveFocus();
  });

  it("a double click on Skip records one answer and costs one life", async () => {
    const user = userEvent.setup();
    open();
    const card = await screen.findByRole("region", { name: "station" });
    const skip = screen.getByRole("button", { name: en.miniGames.missingLetter.skip });
    act(() => {
      skip.click();
      skip.click();
    });
    expect(within(card).getByText(lives(2))).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.keyboard("o");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("ouc");
    await user.keyboard("{Enter}");
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(within(end).getByText(lives(2))).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledWith("missing_letter", 2, 3);
  });

  it("the last letter, then Skip at once: one result and the real score", async () => {
    const user = userEvent.setup();
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    const skip = screen.getByRole("button", { name: en.miniGames.missingLetter.skip });
    act(() => {
      fireEvent.change(blanks()[0], { target: { value: "a" } });
      skip.click();
    });
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.queryByText(en.miniGames.skipped)).toBeNull();
    expect(within(card).getByText(lives(3))).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.keyboard("o");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("ouc");
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: en.exercise.end.title });
    expect(submitMiniGameScore).toHaveBeenCalledWith("missing_letter", 3, 3);
  });

  it("an answer useMiniGame refuses shows nothing and costs no life", async () => {
    const user = userEvent.setup();
    refuse.on = true;
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    await user.keyboard("x");
    await user.click(screen.getByRole("button", { name: en.miniGames.missingLetter.skip }));
    expect(container.querySelector("[data-exercise-feedback]")).toBeNull();
    expect(within(card).getByText(lives(3))).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(blanks()).toHaveLength(1);
  });

  it("after Next the next word's first blank has focus", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("a");
    await user.click(await screen.findByRole("button", { name: en.miniGames.missingLetter.next }));
    await screen.findByRole("region", { name: "bridge" });
    const [blank] = blanks();
    expect(blank).toHaveAccessibleName("Letter 2 of 4");
    expect(blank).toHaveFocus();
    expect(blank).toHaveValue("");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("ends with the score, the lives and each word, sent once", async () => {
    const user = userEvent.setup();
    open();
    await playRound(user);
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("3 of 3 right")).toBeInTheDocument();
    expect(within(end).getByText(lives(3))).toBeInTheDocument();
    expect(await within(end).findByText("+6 XP earned")).toBeInTheDocument();
    expect(within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem")).toHaveLength(3);
    expect(saveGameMistakes).not.toHaveBeenCalled();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("missing_letter", 3, 3);
  });

  it("Again starts a new round in place", async () => {
    const user = userEvent.setup();
    open();
    await playRound(user);
    await screen.findByText("+6 XP earned");
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    const card = await screen.findByRole("region", { name: "station" });
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    const [blank] = blanks();
    expect(blank).toHaveFocus();
    expect(card).not.toHaveFocus();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(within(card).getByText(lives(3))).toBeInTheDocument();
  });

  it("too few words says so with the way back; a failed load offers Retry", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValueOnce(WORDS.slice(0, 2));
    const first = open();
    expect(await screen.findByText(en.miniGames.short)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
    first.unmount();

    getRandomWords.mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.miniGames.loadError);
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    await screen.findByRole("region", { name: "station" });
    expect(blanks()[0]).toHaveFocus();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.missingLetter)).toEqual(keyPaths(en.miniGames.missingLetter));
    expect(JSON.stringify(fr.miniGames.missingLetter)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    const card = await screen.findByRole("region", { name: "station" });
    expect(within(card).getByText(fr.miniGames.missingLetter.prompt)).toBeInTheDocument();
    expect(blanks()[0]).toHaveAccessibleName("Lettre 2 sur 4");
    expect(within(card).getByText("Vies : 3 sur 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.miniGames.missingLetter.skip })).toBeInTheDocument();
  });
});
