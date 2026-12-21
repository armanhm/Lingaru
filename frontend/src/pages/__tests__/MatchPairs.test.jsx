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

import { getRandomWords } from "../../api/content";
import { submitMiniGameScore } from "../../api/gamification";
import { saveGameMistakes } from "../../api/progress";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";
import MatchPairs from "../MatchPairs";

// Made-up words. With Math.random fixed at 0.99 the shuffle keeps the order,
// so the cards read: la gare, station, le pont, bridge, doucement, gently.
const WORDS = [
  { id: 51, french: "la gare", english: "station" },
  { id: 52, french: "le pont", english: "bridge" },
  { id: 53, french: "doucement", english: "gently" },
];
const NEW_WORDS = [
  { french: "la rivière", english: "river" },
  { french: "le jardin", english: "garden" },
  { french: "souvent", english: "often" },
];
const NAMES = ["la gare", "station", "le pont", "bridge", "doucement", "gently"];

function open() {
  return render(
    <MemoryRouter initialEntries={["/mini-games/match-pairs"]}>
      <Routes>
        <Route path="/mini-games/match-pairs" element={<MatchPairs />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

// Lets the mocked load settle (fake timers: findBy* would wait on timers that
// do not run).
const flush = () => act(async () => {});
const tick = (ms) => act(() => vi.advanceTimersByTime(ms));

const grid = () => screen.getByRole("group", { name: en.miniGames.matchPairs.cards });
const cards = () => within(grid()).getAllByRole("button");
const card = (place) => cards()[place - 1];
const turn = (place) => fireEvent.click(card(place));
const faceDown = (place) => `Card ${place}, face down`;
const status = () => screen.getByRole("status");

// Loads the round and lets the look run out: the cards are face down.
async function start() {
  const view = open();
  await flush();
  tick(3000);
  return view;
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  auth.user = {
    username: "camille",
    target_language: "fr",
    preferences: { match_pairs_count: 3, match_pairs_preview: 3, listening_challenge_rounds: 3 },
  };
  getRandomWords.mockResolvedValue(structuredClone(WORDS));
  submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 5 } });
  saveGameMistakes.mockResolvedValue({ data: { saved: 1 } });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("MatchPairs", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/match-pairs")).toEqual({
      element: "<Surface sky focus><MatchPairs /></Surface>",
      inGroup: false,
    });
  });

  it("shows every card face up for the look, then turns them down", async () => {
    open();
    await flush();
    expect(getRandomWords).toHaveBeenCalledWith(3, { singleWord: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.matchPairs })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: en.miniGames.matchPairs.prompt })).toBeInTheDocument();
    expect(status()).toHaveTextContent("Remember where each word is: 3");
    expect(cards()).toHaveLength(6);
    cards().forEach((button, i) => {
      expect(button).toHaveAccessibleName(NAMES[i]);
      expect(button).toHaveAttribute("aria-disabled", "true");
    });
    expect(within(grid()).getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(within(grid()).getByText("station")).toHaveAttribute("lang", "en");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();

    tick(1000);
    expect(status()).toHaveTextContent("Remember where each word is: 2");
    tick(2000);
    expect(status()).toHaveTextContent(en.miniGames.matchPairs.start);
    cards().forEach((button, i) => {
      expect(button).toHaveAccessibleName(faceDown(i + 1));
      expect(button).not.toHaveAttribute("aria-disabled");
    });
    expect(screen.getByText("0 moves")).toBeInTheDocument();
    expect(screen.getByText("Time 0:00")).toBeInTheDocument();
    tick(2000);
    expect(screen.getByText("Time 0:02")).toBeInTheDocument();
    // Never on the first load.
    expect(document.body).toHaveFocus();
  });

  it("the clock counts real time, even when the browser holds back its ticks", async () => {
    await start();
    // A tab in the background: ten seconds pass and no tick runs.
    vi.setSystemTime(Date.now() + 10000);
    tick(1000);
    expect(screen.getByText("Time 0:11")).toBeInTheDocument();
    for (const place of [1, 2, 3, 4, 5, 6]) turn(place);
    await flush();
    expect(screen.getByText("3 pairs in 3 moves, in 0:11")).toBeInTheDocument();
  });

  it("the live line keeps room for two lines on a phone, so the cards do not jump when it wraps", async () => {
    await start();
    expect(status()).toHaveClass("min-h-12", "sm:min-h-6");
  });

  it("the cards are buttons in the tab order; Enter turns one", async () => {
    // No look, and real timers: userEvent waits on timers that are fake.
    vi.useRealTimers();
    auth.user.preferences.match_pairs_preview = 0;
    const user = userEvent.setup();
    const { container } = open();
    await screen.findByRole("button", { name: faceDown(1) });
    for (const button of cards()) {
      expect(button.tagName).toBe("BUTTON");
      expect(button).not.toHaveAttribute("tabindex");
    }
    // Only the card itself (focused from code) is out of the tab order.
    expect(container.querySelectorAll('[tabindex="-1"]')).toHaveLength(1);

    act(() => screen.getByRole("region", { name: en.miniGames.matchPairs.prompt }).focus());
    await user.tab();
    expect(card(1)).toHaveFocus();
    await user.tab();
    expect(card(2)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(card(2)).toHaveAccessibleName("station");
    expect(card(2)).toHaveFocus();
  });

  it("a pair stays turned and is announced; a miss turns back after a moment", async () => {
    await start();
    turn(1);
    turn(2);
    expect(status()).toHaveTextContent("A pair: la gare and station.");
    expect(within(status()).getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(within(status()).getByText("station")).toHaveAttribute("lang", "en");
    expect(card(1)).toHaveAccessibleName(`la gare ${en.miniGames.matchPairs.matched}`);
    expect(card(2)).toHaveAccessibleName(`station ${en.miniGames.matchPairs.matched}`);
    expect(within(card(1)).getByText(en.miniGames.matchPairs.matched)).toHaveClass("sr-only");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(screen.getByText("1 move")).toBeInTheDocument();

    turn(3);
    turn(6);
    expect(status()).toHaveTextContent("Not a pair: le pont and gently.");
    expect(within(status()).getByText("le pont")).toHaveAttribute("lang", "fr");
    expect(within(status()).getByText("gently")).toHaveAttribute("lang", "en");
    expect(card(3)).toHaveAccessibleName("le pont");
    expect(card(6)).toHaveAccessibleName("gently");
    expect(screen.getByText("2 moves")).toBeInTheDocument();
    // A third card during the moment is ignored.
    turn(4);
    expect(card(4)).toHaveAccessibleName(faceDown(4));
    tick(799);
    expect(card(3)).toHaveAccessibleName("le pont");
    tick(1);
    expect(card(3)).toHaveAccessibleName(faceDown(3));
    expect(card(6)).toHaveAccessibleName(faceDown(6));
    expect(card(4)).toHaveAccessibleName(faceDown(4));
    // The pair stays.
    expect(card(1)).toHaveAccessibleName(`la gare ${en.miniGames.matchPairs.matched}`);
    expect(screen.getByText("2 moves")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("a turned or matched card keeps focus and takes no press", async () => {
    await start();
    act(() => card(1).focus());
    turn(1);
    expect(card(1)).toHaveAttribute("aria-disabled", "true");
    expect(card(1)).not.toBeDisabled();
    expect(card(1)).toHaveFocus();
    // Pressing it again is not a second card.
    turn(1);
    expect(screen.getByText("0 moves")).toBeInTheDocument();

    turn(2);
    for (const place of [1, 2]) {
      expect(card(place)).toHaveAttribute("aria-disabled", "true");
      expect(card(place)).not.toBeDisabled();
    }
    expect(card(1)).toHaveFocus();
    // A matched card takes no press: it would start a move.
    turn(1);
    turn(3);
    expect(card(3)).toHaveAccessibleName("le pont");
    expect(screen.getByText("1 move")).toBeInTheDocument();
  });

  it("finding every pair ends with the moves and the time, and sends today's score", async () => {
    await start();
    tick(5000);
    act(() => card(6).focus());
    for (const place of [1, 2, 3, 4, 5, 6]) turn(place);
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("3 pairs in 3 moves, in 0:05")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("match_pairs", 7, 6, 3);
    expect(within(end).getByText("+5 XP earned")).toBeInTheDocument();
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(within(items[0]).getByText("station")).toHaveAttribute("lang", "en");
    expect(items[2]).toHaveTextContent("doucement");
    expect(items[2]).toHaveTextContent("gently");
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    // The card that had focus is gone: the end has it.
    expect(end).toHaveFocus();
    tick(60000);
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    // No miss: nothing for the mistake journal.
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("a French card turned with the wrong English one is a meaning mistake, sent once at the end", async () => {
    await start();
    // la gare + bridge, la gare + le pont (two French: memory, not meaning),
    // bridge + doucement, la gare + bridge again.
    for (const [a, b] of [[1, 4], [1, 3], [4, 5], [1, 4]]) {
      turn(a);
      turn(b);
      tick(800);
    }
    expect(saveGameMistakes).not.toHaveBeenCalled();
    for (const place of [1, 2, 3, 4, 5, 6]) turn(place);
    await flush();
    expect(screen.getByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("match_pairs", [
      { vocabulary_id: 51, prompt: "la gare", user_answer: "bridge", correct_answer: "station", mistake_type: "meaning" },
      { vocabulary_id: 53, prompt: "doucement", user_answer: "bridge", correct_answer: "gently", mistake_type: "meaning" },
    ]);
  });

  it("a mistake save that fails keeps the end as it is", async () => {
    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await start();
    turn(1);
    turn(4);
    tick(800);
    for (const place of [1, 2, 3, 4, 5, 6]) turn(place);
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("3 pairs in 4 moves, in 0:00")).toBeInTheDocument();
    expect(within(end).getByText("+5 XP earned")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error");
  });

  it("Again shuffles a new round in place", async () => {
    await start();
    for (const place of [1, 2, 3, 4, 5, 6]) turn(place);
    await flush();
    getRandomWords.mockResolvedValueOnce(structuredClone(NEW_WORDS));
    fireEvent.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await flush();
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    const region = screen.getByRole("region", { name: en.miniGames.matchPairs.prompt });
    expect(region).toHaveFocus();
    expect(status()).toHaveTextContent("Remember where each word is: 3");
    expect(card(1)).toHaveAccessibleName("la rivière");
    expect(card(6)).toHaveAccessibleName("often");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    tick(3000);
    expect(card(1)).toHaveAccessibleName(faceDown(1));
    expect(screen.getByText("0 moves")).toBeInTheDocument();
    expect(screen.getByText("Time 0:00")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
  });

  it("leaving during the look or a miss changes nothing", async () => {
    const first = open();
    await flush();
    tick(1000);
    expect(status()).toHaveTextContent("Remember where each word is: 2");
    first.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(5000);

    const second = await start();
    turn(1);
    turn(4);
    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(5000);
    expect(submitMiniGameScore).not.toHaveBeenCalled();
  });

  it("cards side by side share one height, and a long meaning wraps inside its card", async () => {
    await start();
    expect(grid()).toHaveClass("grid", "auto-rows-fr");
    for (const button of cards()) {
      expect(button).toHaveClass("h-full", "[overflow-wrap:anywhere]");
      expect(button.className).not.toMatch(/aspect-/);
    }
  });

  it("Escape leaves to the mini-games", async () => {
    await start();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByText("The hub")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("too few words says so with the way back", async () => {
    getRandomWords.mockResolvedValueOnce(WORDS.slice(0, 2));
    open();
    await flush();
    expect(screen.getByText(en.miniGames.short)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.matchPairs)).toEqual(keyPaths(en.miniGames.matchPairs));
    expect(JSON.stringify(fr.miniGames.matchPairs)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    await flush();
    expect(screen.getByRole("region", { name: fr.miniGames.matchPairs.prompt })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Retiens où est chaque mot : 3");
    tick(3000);
    const group = screen.getByRole("group", { name: fr.miniGames.matchPairs.cards });
    expect(within(group).getByRole("button", { name: "Carte 1, face cachée" })).toBeInTheDocument();
    expect(screen.getByText("0 coup")).toBeInTheDocument();
  });
});
