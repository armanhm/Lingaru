import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
import GenderSnap from "../GenderSnap";

// Five made-up gendered words.
const WORDS = [
  { id: 31, french: "la gare", english: "station", part_of_speech: "noun", gender: "f" },
  { id: 32, french: "le pont", english: "bridge", part_of_speech: "noun", gender: "m" },
  { id: 33, french: "la rivière", english: "river", part_of_speech: "noun", gender: "f" },
  { id: 34, french: "le jardin", english: "garden", part_of_speech: "noun", gender: "m" },
  { id: 35, french: "la tarte", english: "tart", part_of_speech: "noun", gender: "f" },
];

// The pause on the result, then the card's flight.
const PAUSE = 1200;
const FLY = 450;

function open() {
  return render(
    <MemoryRouter initialEntries={["/mini-games/gender-snap"]}>
      <Routes>
        <Route path="/mini-games/gender-snap" element={<GenderSnap />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const flush = () => act(async () => {});
const tick = (ms) => act(() => vi.advanceTimersByTime(ms));
// Keys as the page hears them, all in one act (no render between them), so
// they come faster than React; userEvent would wait on timers that are fake.
const press = (...keys) =>
  act(() => {
    for (const key of keys) fireEvent.keyDown(document.activeElement ?? document.body, { key });
  });

const choices = () => screen.getByRole("group", { name: en.miniGames.genderSnap.answers });
const laButton = () => within(choices()).getByRole("button", { name: en.miniGames.genderSnap.la });
const leButton = () => within(choices()).getByRole("button", { name: en.miniGames.genderSnap.le });
const results = (container) => container.querySelectorAll("[data-exercise-feedback]");

// A drag of the card from x 100 to x 100 + dx.
function drag(card, dx) {
  fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(card, { clientX: 100 + dx, clientY: 100, pointerId: 1 });
  fireEvent.pointerUp(card, { clientX: 100 + dx, clientY: 100, pointerId: 1 });
}

// Answers each word right by its arrow, through the pause and the flight.
async function playRound() {
  for (const word of WORDS) {
    press(word.gender === "m" ? "ArrowRight" : "ArrowLeft");
    tick(PAUSE + FLY);
  }
  await flush();
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  vi.useFakeTimers();
  refuse.on = false;
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture = vi.fn();
  auth.user = {
    username: "camille",
    target_language: "fr",
    preferences: { speed_round_questions: 3, speed_round_timer: 45, gender_snap_rounds: 5 },
  };
  getRandomWords.mockResolvedValue(structuredClone(WORDS));
  submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 7 } });
  saveGameMistakes.mockResolvedValue({ data: { saved: 1 } });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("GenderSnap", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/gender-snap")).toEqual({
      element: "<Surface sky focus><GenderSnap /></Surface>",
      inGroup: false,
    });
  });

  it("asks le or la for a word without its article", async () => {
    open();
    await flush();
    expect(getRandomWords).toHaveBeenCalledWith(5, { singleWord: true, gendered: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.genderSnap })).toBeInTheDocument();
    const card = screen.getByRole("region", { name: "gare" });
    expect(within(card).getByText("gare")).toHaveAttribute("lang", "fr");
    expect(within(card).queryByText("la gare")).toBeNull();
    expect(within(card).getByText("station")).toBeInTheDocument();
    expect(within(card).getByText(en.miniGames.genderSnap.prompt)).toBeInTheDocument();
    expect(within(card).getByText(en.dictionary.pos.noun)).toBeInTheDocument();
    expect(laButton()).toHaveTextContent("la, feminine");
    expect(leButton()).toHaveTextContent("le, masculine");
    expect(screen.getByText(en.miniGames.genderSnap.keys)).toBeInTheDocument();
    expect(screen.getByText("0 of 5")).toBeInTheDocument();
    // The drag overlays are words, never a colour alone, and only while dragging.
    expect(card.querySelector("[data-swipe]")).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it("answers by button, by key 1 and 2 and by the arrows", async () => {
    const { container } = open();
    await flush();
    // ArrowLeft is la: "la gare" is right.
    press("ArrowLeft");
    const result = container.querySelector('[data-exercise-feedback="right"]');
    expect(result).not.toBeNull();
    expect(within(result).getByText("la gare")).toHaveAttribute("lang", "fr");
    tick(PAUSE + FLY);
    // ArrowRight is le: "le pont" is right.
    press("ArrowRight");
    expect(container.querySelector('[data-exercise-feedback="right"]')).toHaveTextContent("le pont");
    tick(PAUSE + FLY);
    // Key 2 is le: "la rivière" is not, struck through beside the right one.
    press("2");
    expect(container.querySelector('[data-exercise-feedback="wrong"]')).not.toBeNull();
    expect(screen.getByText("le rivière").closest("del")).not.toBeNull();
    expect(screen.getByText("la rivière").closest("ins")).not.toBeNull();
    tick(PAUSE + FLY);
    // Key 1 is la: "le jardin" is not.
    press("1");
    expect(screen.getByText("la jardin").closest("del")).not.toBeNull();
    tick(PAUSE + FLY);
    // The button.
    fireEvent.click(laButton());
    expect(container.querySelector('[data-exercise-feedback="right"]')).toHaveTextContent("la tarte");
  });

  it("a swipe past the threshold answers; a short drag springs back", async () => {
    const { container } = open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    // While dragging, the card leans and says which article it is heading for.
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.style.transform).toContain("translateX(100px)");
    expect(card.querySelector('[data-swipe="le"]')).toHaveTextContent("le");
    fireEvent.pointerUp(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.querySelector("[data-swipe]")).toBeNull();
    // Right is le: "la gare" is not.
    expect(results(container)).toHaveLength(1);
    expect(screen.getByText("le gare").closest("del")).not.toBeNull();
    tick(PAUSE + FLY);

    drag(card, 30);
    expect(results(container)).toHaveLength(0);
    expect(card.style.transform).toContain("translateX(0px)");
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    drag(card, -30);
    expect(results(container)).toHaveLength(0);
    // A press on the sound button is not a drag.
    const listen = within(card).getByRole("button", { name: i18n.t("reading.listen", { text: "pont" }) });
    fireEvent.pointerDown(listen, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.style.transform).toContain("translateX(0px)");
    expect(results(container)).toHaveLength(0);
    drag(card, -100);
    expect(results(container)).toHaveLength(1);
    expect(screen.getByText("la pont").closest("del")).not.toBeNull();
  });

  it("a drag mostly up or down, or one the browser takes over, answers nothing", async () => {
    const { container } = open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 180, clientY: 300, pointerId: 1 });
    fireEvent.pointerUp(card, { clientX: 180, clientY: 300, pointerId: 1 });
    expect(results(container)).toHaveLength(0);
    expect(card.style.transform).toContain("translateX(0px)");
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 250, clientY: 100, pointerId: 1 });
    fireEvent.pointerCancel(card, { pointerId: 1 });
    expect(results(container)).toHaveLength(0);
    expect(card.style.transform).toContain("translateX(0px)");
    expect(screen.getByText("0 of 5")).toBeInTheDocument();
  });

  it("one answer however fast keys come", async () => {
    const { container } = open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    act(() => leButton().focus());
    press("ArrowLeft", "ArrowRight");
    expect(results(container)).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    expect(laButton()).toHaveAttribute("aria-disabled", "true");
    // The card does not move during the result, and a swipe answers nothing.
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.style.transform).toContain("translateX(0px)");
    expect(card.querySelector("[data-swipe]")).toBeNull();
    fireEvent.pointerUp(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(results(container)).toHaveLength(1);
    tick(PAUSE);
    expect(card).toHaveAccessibleName("gare");
    tick(FLY - 1);
    expect(card).toHaveAccessibleName("gare");
    tick(1);
    expect(card).toHaveAccessibleName("pont");
    expect(results(container)).toHaveLength(0);
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    expect(leButton()).toHaveFocus();

    // The la button twice in one tick: one result, and it keeps focus.
    act(() => laButton().focus());
    act(() => {
      fireEvent.click(laButton());
      fireEvent.click(laButton());
    });
    expect(results(container)).toHaveLength(1);
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
    expect(laButton()).toHaveFocus();
    tick(PAUSE + FLY);
    expect(card).toHaveAccessibleName("rivière");
    expect(laButton()).toHaveFocus();
  });

  it("an answer useMiniGame refuses shows nothing and holds nothing", async () => {
    refuse.on = true;
    const { container } = open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    press("ArrowLeft");
    fireEvent.click(leButton());
    drag(card, 100);
    expect(results(container)).toHaveLength(0);
    expect(laButton()).not.toHaveAttribute("aria-disabled");
    expect(vi.getTimerCount()).toBe(0);
    tick(PAUSE + FLY);
    expect(card).toHaveAccessibleName("gare");
    expect(card.style.transform).toContain("translateX(0px)");
  });

  it("ends with each word and its article", async () => {
    open();
    await flush();
    // The buttons go with the last word: the end takes focus.
    act(() => laButton().focus());
    await playRound();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("5 of 5 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("gender_snap", 5, 5);
    // All right: nothing for the mistake journal.
    expect(saveGameMistakes).not.toHaveBeenCalled();
    expect(within(end).getByText("+7 XP earned")).toBeInTheDocument();
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector('[lang="fr"]').textContent)).toEqual(WORDS.map((w) => w.french));
    expect(end).toHaveFocus();
  });

  it("an elided noun shows the French as stored with its gender word, in the result and the end list", async () => {
    // Made-up words: l'arbre hides its article, so "le arbre" would be wrong French.
    const elided = [
      { french: "l'arbre", english: "tree", part_of_speech: "noun", gender: "m" },
      { french: "l'eau", english: "water", part_of_speech: "noun", gender: "f" },
      ...WORDS.slice(2),
    ];
    getRandomWords.mockResolvedValue(structuredClone(elided));
    const { container } = open();
    await flush();
    expect(screen.getByRole("region", { name: "arbre" })).toBeInTheDocument();
    press("ArrowRight");
    const right = container.querySelector('[data-exercise-feedback="right"]');
    expect(within(right).getByText("l'arbre, masculin")).toHaveAttribute("lang", "fr");
    expect(screen.queryByText(/le arbre/)).toBeNull();
    tick(PAUSE + FLY);
    press("ArrowRight");
    expect(screen.getByText("l'eau, masculin").closest("del")).not.toBeNull();
    expect(screen.getByText("l'eau, féminin").closest("ins")).not.toBeNull();
    tick(PAUSE + FLY);
    for (const word of elided.slice(2)) {
      press(word.gender === "m" ? "ArrowRight" : "ArrowLeft");
      tick(PAUSE + FLY);
    }
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector('[lang="fr"]').textContent)).toEqual([
      "l'arbre, masculin",
      "l'eau, féminin",
      ...WORDS.slice(2).map((w) => w.french),
    ]);
  });

  it("a wrong gender goes to the mistake journal as the form chosen, once at the end", async () => {
    getRandomWords.mockResolvedValue([
      { id: 36, french: "l'eau", english: "water", part_of_speech: "noun", gender: "f" },
      ...structuredClone(WORDS.slice(1)),
    ]);
    open();
    await flush();
    // l'eau as masculine, le pont as feminine, the rest right.
    press("ArrowRight");
    tick(PAUSE + FLY);
    press("ArrowLeft");
    tick(PAUSE + FLY);
    for (const word of WORDS.slice(2)) {
      expect(saveGameMistakes).not.toHaveBeenCalled();
      press(word.gender === "m" ? "ArrowRight" : "ArrowLeft");
      tick(PAUSE + FLY);
    }
    await flush();
    expect(screen.getByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("gender_snap", [
      { vocabulary_id: 36, prompt: "water", user_answer: "l'eau, masculin", correct_answer: "l'eau, féminin", mistake_type: "gender" },
      { vocabulary_id: 32, prompt: "bridge", user_answer: "la pont", correct_answer: "le pont", mistake_type: "gender" },
    ]);
  });

  it("a mistake save that fails keeps the end as it is", async () => {
    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    open();
    await flush();
    for (const word of WORDS) {
      press(word.gender === "m" ? "ArrowLeft" : "ArrowRight");
      tick(PAUSE + FLY);
    }
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("0 of 5 right")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error");
  });

  it("the card lets a phone scroll the page up and down", async () => {
    open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    expect(card).toHaveClass("touch-pan-y");
    expect(card).not.toHaveClass("touch-none");
  });

  it("Again starts a new round in place", async () => {
    open();
    await flush();
    await playRound();
    fireEvent.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    expect(card).toHaveFocus();
    expect(screen.getByText("0 of 5")).toBeInTheDocument();
    expect(card.style.transform).toContain("translateX(0px)");
    expect(laButton()).not.toHaveAttribute("aria-disabled");
  });

  it("leaving during the pause changes nothing", async () => {
    const view = open();
    await flush();
    for (const word of WORDS.slice(0, 4)) {
      press(word.gender === "m" ? "ArrowRight" : "ArrowLeft");
      tick(PAUSE + FLY);
    }
    press("ArrowLeft");
    tick(PAUSE - 200);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(2000);
    expect(submitMiniGameScore).not.toHaveBeenCalled();

    // And during the flight that follows.
    const again = open();
    await flush();
    for (const word of WORDS.slice(0, 4)) {
      press(word.gender === "m" ? "ArrowRight" : "ArrowLeft");
      tick(PAUSE + FLY);
    }
    press("ArrowLeft");
    tick(PAUSE + 100);
    again.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(2000);
    expect(submitMiniGameScore).not.toHaveBeenCalled();
  });

  it("a learner of English sees it is coming, with the way back", async () => {
    auth.user = { ...auth.user, target_language: "en" };
    open();
    await flush();
    expect(screen.getByText(en.common.comingSoonForEnglish)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
    expect(getRandomWords).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: en.miniGames.genderSnap.answers })).toBeNull();
  });

  it("too few words says so with the way back", async () => {
    getRandomWords.mockResolvedValueOnce(WORDS.slice(0, 4));
    open();
    await flush();
    expect(screen.getByText(en.miniGames.short)).toBeInTheDocument();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.genderSnap)).toEqual(keyPaths(en.miniGames.genderSnap));
    expect(JSON.stringify(fr.miniGames.genderSnap)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    await flush();
    const card = screen.getByRole("region", { name: "gare" });
    // getByText folds the no-break space before "?" into a space.
    expect(within(card).getByText(fr.miniGames.genderSnap.prompt.replace(/\s+/g, " "))).toBeInTheDocument();
    const group = screen.getByRole("group", { name: fr.miniGames.genderSnap.answers });
    expect(within(group).getByRole("button", { name: fr.miniGames.genderSnap.la })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: fr.miniGames.genderSnap.le })).toBeInTheDocument();
    expect(screen.getByText(fr.miniGames.genderSnap.keys)).toBeInTheDocument();
  });
});
