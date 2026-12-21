import { StrictMode } from "react";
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
import WordScramble from "../WordScramble";

// Made-up words. With Math.random fixed at 0 the tiles of "gare" read
// a, r, e, g (never the word itself).
const WORDS = [
  { id: 11, french: "la gare", english: "station" },
  { id: 12, french: "le pont", english: "bridge" },
  { id: 13, french: "doucement", english: "gently" },
];

function open({ strict = false } = {}) {
  const ui = (
    <MemoryRouter initialEntries={["/mini-games/word-scramble"]}>
      <Routes>
        <Route path="/mini-games/word-scramble" element={<WordScramble />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{ui}</StrictMode> : ui);
}

// Lets the mocked load settle (for tests on fake timers, where findBy* waits
// on timers that do not run).
const flush = () => act(async () => {});

// Keys as the page hears them, one render each, where userEvent would wait on
// timers that are fake.
function press(...keys) {
  for (const key of keys) fireEvent.keyDown(document.activeElement ?? document.body, { key });
}

const letters = () => screen.getByRole("group", { name: en.miniGames.wordScramble.letters });
const answer = () => screen.getByRole("group", { name: en.miniGames.wordScramble.answer });

// The first word right, the second skipped, the third right.
async function playRound(user) {
  await screen.findByRole("region", { name: "station" });
  await user.keyboard("gare");
  await screen.findByText(en.exercise.feedback.right);
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: "bridge" });
  await user.click(screen.getByRole("button", { name: en.miniGames.wordScramble.skip }));
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: "gently" });
  await user.keyboard("doucement");
  await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  refuse.on = false;
  vi.spyOn(Math, "random").mockReturnValue(0);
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("WordScramble", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/word-scramble")).toEqual({
      element: "<Surface sky focus><WordScramble /></Surface>",
      inGroup: false,
    });
  });

  it("asks for the French word for the English one; the bar counts words and leads back", async () => {
    open();
    const card = await screen.findByRole("region", { name: "station" });
    expect(getRandomWords).toHaveBeenCalledWith(3, { singleWord: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.wordScramble })).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/mini-games");
    expect(within(card).getByRole("timer")).toHaveTextContent("30 s left");
    expect(within(card).getByText(en.miniGames.wordScramble.prompt)).toBeInTheDocument();
    // The article, a hint, in French.
    expect(within(card).getByText("la")).toHaveAttribute("lang", "fr");
    // Never on the first load.
    expect(document.body).toHaveFocus();
  });

  it("the letter tiles are buttons a keyboard reaches (#113)", async () => {
    const user = userEvent.setup();
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    const tiles = within(letters()).getAllByRole("button");
    expect(tiles).toHaveLength(4);
    expect(tiles.map((b) => b.textContent)).toEqual(["a", "r", "e", "g"]);
    for (const tile of tiles) expect(tile).not.toHaveAttribute("tabindex", "-1");
    // Only the card itself (focused from code) is out of the tab order.
    expect(container.querySelectorAll('[tabindex="-1"]')).toHaveLength(1);
    expect(within(answer()).queryAllByRole("button")).toHaveLength(0);
    expect(within(answer()).getByText("Letter 1 of 4, empty")).toHaveClass("sr-only");

    act(() => card.focus());
    await user.tab();
    expect(tiles[0]).toHaveFocus();
    await user.keyboard("{Enter}");
    const placed = within(answer()).getAllByRole("button");
    expect(placed).toHaveLength(1);
    expect(placed[0]).toHaveTextContent("a");
    expect(placed[0]).toHaveAccessibleName("Take back a");
    expect(tiles[0]).toHaveAttribute("aria-disabled", "true");
    expect(tiles[0]).toHaveFocus();

    // A used tile takes nothing more; the placed letter goes back.
    await user.keyboard("{Enter}");
    expect(within(answer()).getAllByRole("button")).toHaveLength(1);
    await user.click(placed[0]);
    expect(within(answer()).queryAllByRole("button")).toHaveLength(0);
    expect(tiles[0]).not.toHaveAttribute("aria-disabled");
    // The slot that had focus is gone: the tile that came back has it.
    expect(tiles[0]).toHaveFocus();
  });

  it("taking back a letter from the keyboard keeps focus on the tile that came back", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    const tiles = within(letters()).getAllByRole("button");
    await user.keyboard("are");
    // Enter on the last filled slot: it becomes an empty box.
    act(() => within(answer()).getAllByRole("button")[2].focus());
    await user.keyboard("{Enter}");
    expect(within(answer()).getAllByRole("button")).toHaveLength(2);
    expect(tiles[2]).toHaveFocus();
    // Backspace while a slot has focus: the same.
    act(() => within(answer()).getAllByRole("button")[0].focus());
    await user.keyboard("{Backspace}");
    expect(within(answer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["a"]);
    expect(tiles[1]).toHaveFocus();
    // A middle slot: its letter goes back and that tile has focus.
    await user.keyboard("r");
    act(() => within(answer()).getAllByRole("button")[0].focus());
    await user.keyboard(" ");
    expect(within(answer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["r"]);
    expect(tiles[0]).toHaveFocus();
  });

  it("typing a letter places a matching tile, accents aside; Backspace takes the last back", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([{ french: "le café", english: "coffee" }, ...WORDS.slice(1)]);
    open();
    await screen.findByRole("region", { name: "coffee" });
    await user.keyboard("e");
    expect(within(answer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["é"]);
    await user.keyboard("C");
    expect(within(answer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["é", "c"]);
    // A letter the word does not have does nothing.
    await user.keyboard("z");
    expect(within(answer()).getAllByRole("button")).toHaveLength(2);
    await user.keyboard("{Backspace}");
    expect(within(answer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["é"]);
    await user.click(screen.getByRole("button", { name: en.miniGames.wordScramble.clear }));
    expect(within(answer()).queryAllByRole("button")).toHaveLength(0);
  });

  // The card's row is 254 px wide at 320 px (jsdom has no layout: the width
  // is given). Both rows are sized alike, so they wrap alike.
  function atWidth(px) {
    return vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
  }
  const lineWidth = (n, size, gap) => `${n * size + (n - 1) * gap}px`;

  it("a short word sits on one line in both rows, its circles at full size, with a stronger edge", async () => {
    atWidth(254);
    open();
    await screen.findByRole("region", { name: "station" });
    for (const group of [answer(), letters()]) {
      expect(group).toHaveClass("flex", "flex-wrap", "justify-center");
      expect(group).toHaveAttribute("data-lines", "1");
      expect(group.style.width).toBe(lineWidth(4, 44, 8));
    }
    for (const tile of within(letters()).getAllByRole("button")) {
      expect(tile.style.width).toBe("44px");
      expect(tile.style.height).toBe("44px");
      expect(tile).toHaveClass("border-fg/50", "dark:border-fg/40");
    }
    const slot = answer().querySelector("span.border-dashed");
    expect(slot).toHaveClass("border-fg/50", "dark:border-fg/40");
  });

  it("a long word splits into two balanced lines in both rows (7 and 6 for 13 letters)", async () => {
    atWidth(254);
    getRandomWords.mockResolvedValue([{ french: "le réfrigérateur", english: "fridge" }, ...WORDS.slice(0, 2)]);
    open();
    await screen.findByRole("region", { name: "fridge" });
    const size = within(letters()).getAllByRole("button")[0].style.width;
    expect(parseFloat(size)).toBeGreaterThanOrEqual(32);
    for (const group of [answer(), letters()]) {
      expect(group).toHaveAttribute("data-lines", "2");
      // Room for exactly 7 circles a line: the 13 wrap as 7 and 6.
      // Compared as numbers: jsdom 31 serializes a length the way browsers do,
      // so 253.59999999999997px reads back as 253.6px.
      expect(parseFloat(group.style.width)).toBeCloseTo(parseFloat(lineWidth(7, parseFloat(size), 4)), 3);
    }
  });

  it("spelling the word shows Right with the word, focus on the card", async () => {
    const user = userEvent.setup();
    const { container } = open();
    const card = await screen.findByRole("region", { name: "station" });
    await user.keyboard("gare");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    const word = within(container.querySelector("[data-exercise-feedback]")).getByText("la gare");
    expect(word).toHaveAttribute("lang", "fr");
    expect(card).toHaveFocus();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: i18n.t("reading.listen", { text: "la gare" }) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.miniGames.wordScramble.next })).toBeInTheDocument();
    // The tiles stay, used, and take no more.
    for (const tile of within(letters()).getAllByRole("button")) expect(tile).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("button", { name: en.miniGames.wordScramble.skip })).toBeNull();
  });

  it("a wrong spelling is struck through with the word beside it", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("egar");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByText("egar").closest("del")).not.toBeNull();
    expect(screen.getByText("la gare").closest("ins")).not.toBeNull();
    expect(screen.getByRole("region", { name: "station" })).toHaveFocus();
  });

  it("accented letters in each other's places are mostly right: amber, counted as right", async () => {
    const user = userEvent.setup();
    getRandomWords.mockResolvedValue([{ french: "l'élève", english: "pupil" }, WORDS[1], WORDS[2]]);
    const { container } = open();
    await screen.findByRole("region", { name: "pupil" });
    // "e" places the plain e first; the next two take the accented tiles.
    await user.keyboard("eleve");
    const result = container.querySelector('[data-exercise-feedback="mostly"]');
    expect(result).not.toBeNull();
    expect(within(result).getByText(en.exercise.feedback.mostly)).toHaveClass("text-warn");
    expect(within(result).getByText("l'élève")).toHaveClass("text-warn");
    expect(result).toHaveTextContent(/Mind the accents: é, (è|e)/);
    expect(result.querySelector("del")).toBeNull();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    // It counts as right: the sound of the word shows, as for a right one.
    expect(screen.getByRole("button", { name: i18n.t("reading.listen", { text: "l'élève" }) })).toBeInTheDocument();
  });

  it("Enter continues once", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("gare");
    await screen.findByText(en.exercise.feedback.right);
    await user.keyboard("{Enter}{Enter}");
    const card = await screen.findByRole("region", { name: "bridge" });
    expect(screen.queryByRole("region", { name: "gently" })).toBeNull();
    // After Next the new word's card has focus, and its timer starts again.
    expect(card).toHaveFocus();
    expect(within(card).getByRole("timer")).toHaveTextContent("30 s left");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("time running out counts as wrong once, even in StrictMode (#110)", async () => {
    vi.useFakeTimers();
    const { container } = open({ strict: true });
    await flush();
    const card = screen.getByRole("region", { name: "station" });
    act(() => vi.advanceTimersByTime(29000));
    expect(within(card).getByRole("timer")).toHaveTextContent("1 s left");
    expect(container.querySelector("[data-exercise-feedback]")).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="wrong"]')).not.toBeNull();
    expect(screen.getByText(en.miniGames.timeUp)).toBeInTheDocument();
    // Nothing given: said in words, not struck through and not tagged French.
    const none = screen.getByText(en.exercise.feedback.noAnswer);
    expect(none.closest("del")).toBeNull();
    expect(none.closest('[lang="fr"]')).toBeNull();
    expect(card).toHaveFocus();
    act(() => vi.advanceTimersByTime(30000));
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);
    expect(screen.getByText("1 of 3")).toBeInTheDocument();

    press("Enter");
    press(..."pont");
    press("Enter");
    press(..."doucement");
    press("Enter");
    await flush();
    expect(screen.getByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("word_scramble", 2, 3);
  });

  it("the last letter and the end of the time in one tick give one result and the real score", async () => {
    vi.useFakeTimers();
    const { container } = open();
    await flush();
    // The last letter first, then the last second, before React renders.
    press(..."gar");
    act(() => vi.advanceTimersByTime(29000));
    act(() => {
      fireEvent.keyDown(document.body, { key: "e" });
      vi.advanceTimersByTime(1000);
    });
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.queryByText(en.miniGames.timeUp)).toBeNull();
    act(() => vi.advanceTimersByTime(5000));
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);

    // The last second first, then the last letter.
    press("Enter");
    press(..."pon");
    act(() => vi.advanceTimersByTime(29000));
    act(() => {
      vi.advanceTimersByTime(1000);
      fireEvent.keyDown(document.body, { key: "t" });
    });
    expect(container.querySelectorAll("[data-exercise-feedback]")).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.queryByText(en.miniGames.timeUp)).toBeNull();

    press("Enter");
    press(..."doucement");
    press("Enter");
    await flush();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("word_scramble", 3, 3);
  });

  it("an answer useMiniGame refuses shows nothing: not the letters, Skip or the time", async () => {
    vi.useFakeTimers();
    refuse.on = true;
    const { container } = open();
    await flush();
    const card = screen.getByRole("region", { name: "station" });
    press(..."gare");
    fireEvent.click(screen.getByRole("button", { name: en.miniGames.wordScramble.skip }));
    act(() => vi.advanceTimersByTime(30000));
    expect(container.querySelector("[data-exercise-feedback]")).toBeNull();
    expect(screen.queryByRole("button", { name: en.miniGames.wordScramble.next })).toBeNull();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(card).not.toHaveFocus();
  });

  it("Skip counts as wrong and shows the word", async () => {
    const user = userEvent.setup();
    const { container } = open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("g");
    await user.click(screen.getByRole("button", { name: en.miniGames.wordScramble.skip }));
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByText(en.miniGames.skipped)).toBeInTheDocument();
    expect(container.querySelector('del [lang="fr"]')).toHaveTextContent(/^g$/);
    expect(screen.getByText("la gare").closest("ins")).not.toBeNull();
    expect(screen.getByRole("region", { name: "station" })).toHaveFocus();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("ends with the score, the XP and each word, sent once", async () => {
    const user = userEvent.setup();
    open();
    await playRound(user);
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(await within(end).findByText("+6 XP earned")).toBeInTheDocument();
    expect(within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem")).toHaveLength(3);
    expect(end).toHaveFocus();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("word_scramble", 2, 3);
  });

  it("sends the round's wrong answers to the mistake journal once, at the end", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("egar");
    await screen.findByText(en.exercise.feedback.wrong);
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.click(screen.getByRole("button", { name: en.miniGames.wordScramble.skip }));
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("doucement");
    expect(saveGameMistakes).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
    await screen.findByRole("region", { name: en.exercise.end.title });
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("word_scramble", [
      { vocabulary_id: 11, prompt: "station", user_answer: "egar", correct_answer: "gare", mistake_type: "spelling" },
      { vocabulary_id: 12, prompt: "bridge", user_answer: "", correct_answer: "pont", mistake_type: "spelling" },
    ]);
  });

  it("a learner of English sends no mistakes (new features are French-only)", async () => {
    const user = userEvent.setup();
    auth.user = { ...auth.user, target_language: "en" };
    open();
    await screen.findByRole("region", { name: "station" });
    await user.keyboard("egar");
    await screen.findByText(en.exercise.feedback.wrong);
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "bridge" });
    await user.click(screen.getByRole("button", { name: en.miniGames.wordScramble.skip }));
    await user.keyboard("{Enter}");
    await screen.findByRole("region", { name: "gently" });
    await user.keyboard("doucement");
    await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
    await screen.findByText("1 of 3 right");
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("sends no mistakes when every word was right", async () => {
    const user = userEvent.setup();
    open();
    for (const [name, word] of [["station", "gare"], ["bridge", "pont"], ["gently", "doucement"]]) {
      await screen.findByRole("region", { name });
      await user.keyboard(word);
      await screen.findByText(en.exercise.feedback.right);
      if (name !== "gently") await user.keyboard("{Enter}");
    }
    await user.click(await screen.findByRole("button", { name: en.miniGames.seeResults }));
    await screen.findByText("3 of 3 right");
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("a mistake save that fails keeps the end as it is", async () => {
    const user = userEvent.setup();
    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    open();
    await playRound(user);
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(await within(end).findByText("+6 XP earned")).toBeInTheDocument();
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error");
  });

  it("Again starts a new round in place", async () => {
    const user = userEvent.setup();
    open();
    await playRound(user);
    await screen.findByText("+6 XP earned");
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    const card = await screen.findByRole("region", { name: "station" });
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    expect(card).toHaveFocus();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(within(card).getByRole("timer")).toHaveTextContent("30 s left");
    expect(within(answer()).queryAllByRole("button")).toHaveLength(0);
  });

  it("leaving stops the timer", async () => {
    vi.useFakeTimers();
    const { unmount } = open();
    await flush();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("timer")).toHaveTextContent("25 s left");
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => vi.advanceTimersByTime(60000));
    expect(submitMiniGameScore).not.toHaveBeenCalled();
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
    expect(await screen.findByRole("region", { name: "station" })).toHaveFocus();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.wordScramble)).toEqual(keyPaths(en.miniGames.wordScramble));
    expect(JSON.stringify(fr.miniGames.wordScramble)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    const card = await screen.findByRole("region", { name: "station" });
    expect(within(card).getByText(fr.miniGames.wordScramble.prompt)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: fr.miniGames.wordScramble.letters })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.miniGames.wordScramble.skip })).toBeInTheDocument();
    expect(screen.getByText("Lettre 1 sur 4, vide")).toBeInTheDocument();
  });
});
