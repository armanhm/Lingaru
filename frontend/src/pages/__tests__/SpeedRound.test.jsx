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
// one question, to show the page draws a result only when answer() takes it.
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
import SpeedRound from "../SpeedRound";

// Made-up words.
const WORDS = [
  { id: 41, french: "la gare", english: "station" },
  { id: 42, french: "le pont", english: "bridge" },
  { id: 43, french: "doucement", english: "gently" },
  { french: "la rivière", english: "river" },
  { french: "le jardin", english: "garden" },
  { french: "souvent", english: "often" },
];

// Math.random as buildSpeedQuestions reads it: 0.99 keeps the order of the
// words and shows the right translation; one 0 then another 0 shows the
// first word's translation ("station") on the second question. So the round
// is: la gare = station (true), le pont = station (false), doucement =
// gently (true).
function fixRandom() {
  const spy = vi.spyOn(Math, "random").mockReturnValue(0.99);
  for (let i = 0; i < 5; i++) spy.mockReturnValueOnce(0.99); // the shuffle
  spy.mockReturnValueOnce(0.99); // question 1: the right translation
  spy.mockReturnValueOnce(0).mockReturnValueOnce(0); // question 2: a wrong one, "station"
}

function open() {
  return render(
    <MemoryRouter initialEntries={["/mini-games/speed-round"]}>
      <Routes>
        <Route path="/mini-games/speed-round" element={<SpeedRound />} />
        <Route path="/mini-games" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

// Lets the mocked load settle (fake timers: findBy* would wait on timers that
// do not run).
const flush = () => act(async () => {});
const tick = (ms) => act(() => vi.advanceTimersByTime(ms));
// Keys as the page hears them, all in one act (no render between them), so
// they come faster than React; userEvent would wait on timers that are fake.
const press = (...keys) =>
  act(() => {
    for (const key of keys) fireEvent.keyDown(document.activeElement ?? document.body, { key });
  });

// Loads the round and counts in: the first question shows.
async function start() {
  const view = open();
  await flush();
  tick(3000);
  return view;
}

const choices = () => screen.getByRole("group", { name: en.miniGames.speedRound.answers });
const trueButton = () => within(choices()).getByRole("button", { name: en.miniGames.speedRound.true });
const falseButton = () => within(choices()).getByRole("button", { name: en.miniGames.speedRound.false });
const results = (container) => container.querySelectorAll("[data-exercise-feedback]");
// What the learner said, as the result shows it: struck through when wrong,
// alone when right.
function said(container) {
  const result = container.querySelector("[data-exercise-feedback]");
  const struck = result.querySelector("del");
  return struck ? struck.lastElementChild.textContent : result.querySelector(".text-h3").textContent;
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  vi.useFakeTimers();
  refuse.on = false;
  fixRandom();
  auth.user = {
    username: "camille",
    target_language: "fr",
    preferences: { speed_round_questions: 3, speed_round_timer: 45, gender_snap_rounds: 5 },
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

describe("SpeedRound", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("mini-games/speed-round")).toEqual({
      element: "<Surface sky focus><SpeedRound /></Surface>",
      inGroup: false,
    });
  });

  it("counts in 3, 2, 1, then asks whether the translation is right", async () => {
    open();
    await flush();
    expect(getRandomWords).toHaveBeenCalledWith(6, { singleWord: true });
    expect(screen.getByRole("heading", { level: 1, name: en.miniGames.names.speedRound })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/^3$/);
    expect(screen.getByText("3 questions, 45 seconds")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: en.miniGames.speedRound.answers })).toBeNull();
    tick(1000);
    expect(screen.getByRole("status")).toHaveTextContent(/^2$/);
    tick(1000);
    expect(screen.getByRole("status")).toHaveTextContent(/^1$/);
    tick(1000);

    const card = screen.getByRole("region", { name: "la gare" });
    expect(within(card).getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(within(card).getByText("station")).toBeInTheDocument();
    expect(within(card).getByRole("timer")).toHaveTextContent("45 s left");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(screen.getByText(en.miniGames.speedRound.keys)).toBeInTheDocument();
    // The clock runs once the round is on.
    tick(5000);
    expect(within(card).getByRole("timer")).toHaveTextContent("40 s left");
    // Never on the first load.
    expect(document.body).toHaveFocus();
  });

  it("True and False answer by button, by key 1 and 2, by the arrows and by T, F and V", async () => {
    const { container } = await start();
    const key = (name) => () => press(name);
    const click = (button) => () => fireEvent.click(button());
    const ways = [
      [click(trueButton), "True"],
      [key("2"), "True"],
      [key("ArrowRight"), "True"],
      [key("t"), "True"],
      [key("T"), "True"],
      [key("v"), "True"],
      [key("V"), "True"],
      [click(falseButton), "False"],
      [key("1"), "False"],
      [key("ArrowLeft"), "False"],
      [key("f"), "False"],
      [key("F"), "False"],
    ];
    // One question each, three to a round, Again between rounds.
    for (const [way, given] of ways) {
      if (screen.queryByRole("heading", { name: en.exercise.end.title })) {
        fireEvent.click(screen.getByRole("button", { name: en.exercise.end.again }));
        await flush();
        tick(3000);
      }
      way();
      expect(results(container)).toHaveLength(1);
      expect(said(container)).toBe(given);
      tick(500);
      await flush();
    }
    expect(submitMiniGameScore).toHaveBeenCalledTimes(4);
  });

  it("one answer however fast keys come", async () => {
    const { container } = await start();
    const card = screen.getByRole("region", { name: "la gare" });
    press("ArrowRight", "ArrowRight", "ArrowLeft");
    expect(results(container)).toHaveLength(1);
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    // While the result shows, the buttons hold but stay where they are.
    expect(trueButton()).toHaveAttribute("aria-disabled", "true");
    expect(falseButton()).toHaveAttribute("aria-disabled", "true");
    expect(trueButton()).not.toBeDisabled();
    tick(500);
    expect(card).toHaveAccessibleName("le pont");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(trueButton()).not.toHaveAttribute("aria-disabled");

    // True then False in one tick: one result, the first; the clicked button
    // keeps focus, through the result and into the next question.
    act(() => trueButton().focus());
    act(() => {
      fireEvent.click(trueButton());
      fireEvent.click(falseButton());
    });
    expect(results(container)).toHaveLength(1);
    // "le pont" is not "station": True is wrong.
    expect(container.querySelector('[data-exercise-feedback="wrong"]')).not.toBeNull();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(trueButton()).toHaveFocus();
    tick(500);
    expect(card).toHaveAccessibleName("doucement");
    expect(trueButton()).toHaveFocus();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  // A drag of the card from (100, 100) by dx and dy, released there.
  function drag(card, dx, dy = 0) {
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 });
    fireEvent.pointerUp(card, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 });
  }

  it("a swipe of the card answers: right True, left False", async () => {
    const { container } = await start();
    const card = screen.getByRole("region", { name: "la gare" });
    // A phone still scrolls the page; only a sideways drag is the swipe.
    expect(card).toHaveClass("touch-pan-y", "select-none");
    // While dragged, the card leans toward its answer, in words.
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.querySelector('[data-swipe="true"]')).toHaveTextContent("True");
    expect(card.style.transform).toBe("translateX(100px)");
    fireEvent.pointerUp(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(card.querySelector("[data-swipe]")).toBeNull();
    expect(results(container)).toHaveLength(1);
    expect(said(container)).toBe("True");
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    // The card springs back to show the result.
    expect(card.style.transform).toBe("");
    tick(500);
    expect(card).toHaveAccessibleName("le pont");

    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 20, clientY: 100, pointerId: 1 });
    expect(card.querySelector('[data-swipe="false"]')).toHaveTextContent("False");
    fireEvent.pointerUp(card, { clientX: 20, clientY: 100, pointerId: 1 });
    expect(results(container)).toHaveLength(1);
    expect(said(container)).toBe("False");
    // "le pont" is not "station": False is right.
    expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("a short drag springs back and answers nothing; so does a drag mostly up or down", async () => {
    const { container } = await start();
    const card = screen.getByRole("region", { name: "la gare" });
    drag(card, 40);
    expect(results(container)).toHaveLength(0);
    expect(card.style.transform).toBe("");
    drag(card, -59);
    expect(results(container)).toHaveLength(0);
    // Down (a page scrolled by mouse) past the threshold sideways too: not a swipe.
    drag(card, 80, 200);
    expect(results(container)).toHaveLength(0);
    drag(card, 0, -300);
    expect(results(container)).toHaveLength(0);
    // A drag the browser takes over (the page scrolls) answers nothing either.
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 300, clientY: 100, pointerId: 1 });
    fireEvent.pointerCancel(card, { pointerId: 1 });
    expect(results(container)).toHaveLength(0);
    expect(card.style.transform).toBe("");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    expect(submitMiniGameScore).not.toHaveBeenCalled();
  });

  it("a swipe after an answer does nothing, and none during the count-in", async () => {
    const { container } = open();
    await flush();
    const counting = screen.getByRole("region", { name: en.miniGames.speedRound.prompt });
    drag(counting, 120);
    expect(results(container)).toHaveLength(0);
    tick(3000);
    const card = screen.getByRole("region", { name: "la gare" });
    press("ArrowLeft");
    expect(results(container)).toHaveLength(1);
    expect(said(container)).toBe("False");
    // While the result shows, a swipe neither moves the card nor answers.
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 220, clientY: 100, pointerId: 1 });
    expect(card.querySelector("[data-swipe]")).toBeNull();
    expect(card.style.transform).toBe("");
    fireEvent.pointerUp(card, { clientX: 220, clientY: 100, pointerId: 1 });
    expect(results(container)).toHaveLength(1);
    expect(said(container)).toBe("False");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    tick(500);
    expect(card).toHaveAccessibleName("le pont");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("a key during a drag answers once and the drag then answers nothing", async () => {
    const { container } = await start();
    const card = screen.getByRole("region", { name: "la gare" });
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 100, pointerId: 1 });
    press("ArrowLeft");
    expect(card.querySelector("[data-swipe]")).toBeNull();
    fireEvent.pointerUp(card, { clientX: 200, clientY: 100, pointerId: 1 });
    expect(results(container)).toHaveLength(1);
    expect(said(container)).toBe("False");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("on a touch screen the hint names the swipe; with a mouse, the keys", async () => {
    await start();
    const keys = screen.getByText(en.miniGames.speedRound.keys);
    const swipe = screen.getByText(en.miniGames.speedRound.swipe);
    expect(keys).toHaveClass("pointer-coarse:hidden");
    expect(swipe).toHaveClass("hidden", "pointer-coarse:inline");
    expect(keys.parentElement).toBe(swipe.parentElement);
  });

  it("an answer useMiniGame refuses shows nothing and holds nothing", async () => {
    refuse.on = true;
    const { container } = await start();
    press("ArrowRight", "t");
    fireEvent.click(falseButton());
    expect(results(container)).toHaveLength(0);
    expect(trueButton()).not.toHaveAttribute("aria-disabled");
    tick(500);
    expect(screen.getByRole("region", { name: "la gare" })).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
  });

  it("a wrong translation says what the word means", async () => {
    const { container } = await start();
    press("t");
    tick(500);
    // le pont = station: False is right, and the result says what it means.
    press("f");
    const result = container.querySelector('[data-exercise-feedback="right"]');
    expect(result).not.toBeNull();
    expect(within(result).getByText("It means bridge.")).toBeInTheDocument();
  });

  it("time running out ends the game and sends the real score (#110)", async () => {
    await start();
    press("t");
    tick(500);
    press("f");
    tick(500);
    expect(screen.getByRole("region", { name: "doucement" })).toBeInTheDocument();
    // The buttons go with the round: the end takes focus.
    act(() => trueButton().focus());
    // 1 s gone in results; the rest of the 45 s runs out.
    tick(44000);
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 2 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("speed_round", 2, 3);
    expect(within(end).getByText("+5 XP earned")).toBeInTheDocument();
    expect(end).toHaveFocus();
    tick(60000);
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    // Both answers right, the third never given: nothing for the journal.
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("a wrong meaning taken, and the right one turned down, go to the mistake journal once", async () => {
    await start();
    // la gare = station: False (the right meaning turned down).
    press("f");
    tick(500);
    // le pont = station: True (a wrong meaning taken).
    press("t");
    tick(500);
    expect(saveGameMistakes).not.toHaveBeenCalled();
    press("t");
    tick(500);
    await flush();
    expect(screen.getByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("speed_round", [
      { vocabulary_id: 41, prompt: "la gare", user_answer: "", correct_answer: "station", mistake_type: "meaning" },
      { vocabulary_id: 42, prompt: "le pont", user_answer: "station", correct_answer: "bridge", mistake_type: "meaning" },
    ]);
  });

  it("a mistake save that fails keeps the end as it is", async () => {
    saveGameMistakes.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await start();
    press("t");
    tick(500);
    press("t");
    tick(500);
    press("t");
    tick(500);
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(within(end).getByText("+5 XP earned")).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Mini-game mistakes not saved:", "Error");
  });

  it("ends with each question, what was shown and the answer", async () => {
    await start();
    press("t");
    tick(500);
    press("t");
    tick(500);
    press("t");
    tick(500);
    await flush();
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(submitMiniGameScore).toHaveBeenCalledWith("speed_round", 2, 3);
    const items = within(within(end).getByRole("list", { name: en.miniGames.results })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(items[0]).toHaveTextContent("station");
    expect(items[0]).toHaveTextContent(en.exercise.feedback.right);
    expect(items[0]).toHaveTextContent("The answer: True");
    expect(items[1]).toHaveTextContent("le pont");
    expect(items[1]).toHaveTextContent("station");
    expect(items[1]).toHaveTextContent(en.exercise.feedback.wrong);
    expect(items[1]).toHaveTextContent("The answer: False");
    expect(items[1]).toHaveTextContent("It means bridge.");
    expect(items[2]).toHaveTextContent(en.exercise.feedback.right);
  });

  it("Again counts in again and starts a new round in place", async () => {
    await start();
    tick(45000);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await flush();
    expect(getRandomWords).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(/^3$/);
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    // The count-in's card has focus (Again is gone) and keeps it when the
    // first question shows: it is the same card.
    const card = screen.getByRole("region", { name: en.miniGames.speedRound.prompt });
    expect(card).toHaveFocus();
    tick(3000);
    expect(card).toHaveAccessibleName("la gare");
    expect(card).toHaveFocus();
    expect(within(card).getByRole("timer")).toHaveTextContent("45 s left");
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
  });

  it("leaving stops the timer and the count-in", async () => {
    const first = open();
    await flush();
    tick(1000);
    expect(screen.getByRole("status")).toHaveTextContent(/^2$/);
    first.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(60000);

    const second = await start();
    press("t");
    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
    tick(60000);
    expect(submitMiniGameScore).not.toHaveBeenCalled();
  });

  it("too few words says so with the way back", async () => {
    getRandomWords.mockResolvedValueOnce(WORDS.slice(0, 2));
    open();
    await flush();
    expect(screen.getByText(en.miniGames.short)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames.speedRound)).toEqual(keyPaths(en.miniGames.speedRound));
    expect(JSON.stringify(fr.miniGames.speedRound)).not.toMatch(/\b(vous|votre|vos)\b/i);
    await i18n.changeLanguage("fr");
    open();
    await flush();
    expect(screen.getByRole("region", { name: fr.miniGames.speedRound.prompt })).toBeInTheDocument();
    expect(screen.getByText("3 questions, 45 secondes")).toBeInTheDocument();
    tick(3000);
    const group = screen.getByRole("group", { name: fr.miniGames.speedRound.answers });
    expect(within(group).getByRole("button", { name: fr.miniGames.speedRound.true })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: fr.miniGames.speedRound.false })).toBeInTheDocument();
    expect(screen.getByText(fr.miniGames.speedRound.keys)).toBeInTheDocument();
  });
});
