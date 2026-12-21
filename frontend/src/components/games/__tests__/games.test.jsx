import { StrictMode, useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../i18n";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";

vi.mock("../../../api/gamification", () => ({ submitMiniGameScore: vi.fn() }));
vi.mock("../../../api/progress", () => ({ saveGameMistakes: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_language: "fr" } }));
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => auth }));
const showToast = vi.fn();
vi.mock("../../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));

import { submitMiniGameScore } from "../../../api/gamification";
import { saveGameMistakes } from "../../../api/progress";
import { ExerciseCard } from "../../patterns/exercise";
import { useMiniGame, useCountdown, GameShell, GameResults, GameTimer } from "..";

// Made-up words, in the shape getRandomWords gives.
const WORDS = [
  { id: 1, french: "la gare", english: "station" },
  { id: 2, french: "le pont", english: "bridge" },
  { id: 3, french: "la plage", english: "beach" },
];
const OTHER = [
  { id: 4, french: "le marché", english: "market" },
  { id: 5, french: "la rue", english: "street" },
  { id: 6, french: "le quai", english: "platform" },
];

// A promise the test settles by hand.
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// The hook's state as text, its steps as buttons, and the latest result
// handed to `expose`, for calls made twice in one act.
function Probe({ expose, ...options }) {
  const game = useMiniGame(options);
  useEffect(() => {
    expose?.(game);
  });
  return (
    <div>
      <p data-testid="phase">{game.phase}</p>
      <p data-testid="round">{game.round}</p>
      <p data-testid="index">{game.index}</p>
      <p data-testid="item">{game.item?.french ?? ""}</p>
      <p data-testid="items">{game.items.map((w) => w.french).join(",")}</p>
      <p data-testid="results">{game.results.map((r) => (r.correct ? "R" : "W")).join("")}</p>
      <p data-testid="right">{game.right}</p>
      <p data-testid="answered">{String(game.answered)}</p>
      <p data-testid="xp">{game.xp ?? ""}</p>
      <button type="button" onClick={() => game.answer(true)}>right</button>
      <button type="button" onClick={() => game.answer(false)}>wrong</button>
      <button type="button" onClick={() => game.next()}>next</button>
      <button type="button" onClick={() => game.finish()}>finish</button>
      <button type="button" onClick={() => game.again()}>again</button>
      <button type="button" onClick={() => game.retry()}>retry</button>
    </div>
  );
}

const text = (id) => screen.getByTestId(id).textContent;

beforeEach(async () => {
  await i18n.changeLanguage("en");
  submitMiniGameScore.mockReset();
  saveGameMistakes.mockReset();
  saveGameMistakes.mockResolvedValue({ data: { saved: 1 } });
  auth.user = { target_language: "fr" };
  showToast.mockReset();
});

describe("useMiniGame", () => {
  it("loads the items, plays them in order and finishes with the score once", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 6 } });
    const load = vi.fn().mockResolvedValue(WORDS);
    render(<Probe game="word_scramble" load={load} min={3} />);
    expect(text("phase")).toBe("loading");
    expect(await screen.findByText("playing")).toBeInTheDocument();
    expect(text("item")).toBe("la gare");

    await user.click(screen.getByRole("button", { name: "right" }));
    expect(text("answered")).toBe("true");
    await user.click(screen.getByRole("button", { name: "next" }));
    expect(text("answered")).toBe("false");
    expect(text("item")).toBe("le pont");
    await user.click(screen.getByRole("button", { name: "wrong" }));
    await user.click(screen.getByRole("button", { name: "next" }));
    await user.click(screen.getByRole("button", { name: "right" }));
    await user.click(screen.getByRole("button", { name: "next" }));

    expect(text("phase")).toBe("done");
    expect(text("results")).toBe("RWR");
    expect(text("right")).toBe("2");
    expect(await screen.findByText("6")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "finish" }));
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(submitMiniGameScore).toHaveBeenCalledWith("word_scramble", 2, 3);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("records one answer per item however fast it is called", async () => {
    const api = { current: null };
    render(<Probe expose={(g) => (api.current = g)} game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />);
    await screen.findByText("playing");

    let first;
    let second;
    act(() => {
      first = api.current.answer(true, { given: "gare" });
      second = api.current.answer(false);
    });
    expect([first, second]).toEqual([true, false]);
    expect(text("results")).toBe("R");

    act(() => {
      api.current.next();
      api.current.next();
    });
    expect(text("index")).toBe("1");
    expect(text("answered")).toBe("false");
    expect(api.current.results[0]).toEqual({ item: WORDS[0], correct: true, given: "gare" });
  });

  it("too few items is short; a failed load is an error, and retry loads again", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Probe game="word_scramble" load={() => Promise.resolve(WORDS.slice(0, 2))} min={3} />);
    expect(await screen.findByText("short")).toBeInTheDocument();
    unmount();

    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(WORDS);
    render(<Probe game="word_scramble" load={load} min={3} />);
    expect(await screen.findByText("error")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "retry" }));
    expect(await screen.findByText("playing")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
    expect(text("item")).toBe("la gare");
  });

  it("keeps an inline load: a rerender does not load again", async () => {
    const load = vi.fn().mockResolvedValue(WORDS);
    function Page({ tick }) {
      return (
        <>
          <p>{tick}</p>
          <Probe game="word_scramble" load={() => load()} min={3} />
        </>
      );
    }
    const { rerender } = render(<Page tick={0} />);
    await screen.findByText("playing");
    rerender(<Page tick={1} />);
    rerender(<Page tick={2} />);
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("when not enabled, loads nothing and sends nothing", async () => {
    const user = userEvent.setup();
    const load = vi.fn().mockResolvedValue(WORDS);
    render(<Probe game="gender_snap" load={load} min={3} enabled={false} />);
    await act(async () => {});
    await user.click(screen.getByRole("button", { name: "right" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    expect(load).not.toHaveBeenCalled();
    expect(submitMiniGameScore).not.toHaveBeenCalled();
    expect(text("phase")).toBe("loading");
    expect(text("results")).toBe("");
  });

  it("finish takes the game's own score", async () => {
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 4 } });
    const api = { current: null };
    render(<Probe expose={(g) => (api.current = g)} game="match_pairs" load={() => Promise.resolve([{ id: 9 }])} min={1} />);
    await screen.findByText("playing");
    act(() => api.current.finish({ score: 10, total: 12 }));
    expect(text("phase")).toBe("done");
    expect(submitMiniGameScore).toHaveBeenCalledWith("match_pairs", 10, 12);
    expect(await screen.findByText("4")).toBeInTheDocument();
  });

  it("finish sends the moves with the score when the game gives them", async () => {
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 4 } });
    const api = { current: null };
    render(<Probe expose={(g) => (api.current = g)} game="match_pairs" load={() => Promise.resolve([{ id: 9 }])} min={1} />);
    await screen.findByText("playing");
    act(() => api.current.finish({ score: 10, total: 12, moves: 14 }));
    expect(submitMiniGameScore).toHaveBeenCalledWith("match_pairs", 10, 12, 14);
  });

  it("a score that cannot be saved says so once", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockRejectedValue(new Error("offline"));
    render(<Probe game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />);
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "finish" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    await act(async () => {});
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(en.miniGames.scoreNotSaved, "error");
    expect(text("xp")).toBe("");
  });

  it("Again starts a new round in place", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 6 } });
    const load = vi.fn().mockResolvedValueOnce(WORDS).mockResolvedValueOnce(OTHER);
    render(<Probe game="word_scramble" load={load} min={3} />);
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "right" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    expect(text("phase")).toBe("done");
    expect(text("round")).toBe("0");

    await user.click(screen.getByRole("button", { name: "again" }));
    expect(await screen.findByText("playing")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
    expect(text("results")).toBe("");
    expect(text("round")).toBe("1");
    expect(text("index")).toBe("0");
    expect(text("item")).toBe("le marché");

    // The new round answers and finishes again, once.
    await user.click(screen.getByRole("button", { name: "wrong" }));
    expect(text("results")).toBe("W");
    await user.click(screen.getByRole("button", { name: "finish" }));
    expect(submitMiniGameScore).toHaveBeenCalledTimes(2);
    expect(submitMiniGameScore).toHaveBeenLastCalledWith("word_scramble", 0, 3);
  });

  it("a first load that settles after Again changes nothing", async () => {
    const one = deferred();
    const two = deferred();
    const load = vi.fn().mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise);
    const api = { current: null };
    render(<Probe expose={(g) => (api.current = g)} game="word_scramble" load={load} min={3} />);
    act(() => api.current.again());
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => two.resolve(OTHER));
    expect(text("items")).toBe("le marché,la rue,le quai");
    await act(async () => one.resolve(WORDS));
    expect(text("items")).toBe("le marché,la rue,le quai");
    expect(text("phase")).toBe("playing");

    // A first load that fails late does not turn the round into an error.
    const three = deferred();
    const four = deferred();
    load.mockReturnValueOnce(three.promise).mockReturnValueOnce(four.promise);
    act(() => api.current.again());
    act(() => api.current.again());
    await act(async () => four.resolve(WORDS));
    await act(async () => three.reject(new Error("late")));
    expect(text("phase")).toBe("playing");
    expect(text("item")).toBe("la gare");
  });

  it("sends the round's wrong answers once, at the end, each word once", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 2 } });
    const words = [...WORDS, WORDS[0]];
    render(
      <StrictMode>
        <Probe game="word_scramble" load={() => Promise.resolve(words)} min={3} />
      </StrictMode>,
    );
    await screen.findByText("playing");
    for (const verdict of ["wrong", "right", "wrong", "wrong"]) {
      expect(saveGameMistakes).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: verdict }));
      // The last next() is the end.
      await user.click(screen.getByRole("button", { name: "next" }));
    }
    await user.click(screen.getByRole("button", { name: "finish" }));
    await act(async () => {});
    expect(text("phase")).toBe("done");
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    const [source, sent] = saveGameMistakes.mock.calls[0];
    expect(source).toBe("word_scramble");
    // la gare twice in the round: once.
    expect(sent.map((m) => [m.vocabulary_id, m.correct_answer, m.mistake_type])).toEqual([
      [1, "la gare", "spelling"],
      [3, "la plage", "spelling"],
    ]);
    expect(submitMiniGameScore).toHaveBeenCalledWith("word_scramble", 1, 4);
  });

  it("a learner of English keeps what the games did before: no mistakes are sent", async () => {
    const user = userEvent.setup();
    auth.user = { target_language: "en" };
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 0 } });
    render(<Probe game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />);
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "wrong" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    await act(async () => {});
    expect(text("phase")).toBe("done");
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("sends nothing when every answer was right", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 6 } });
    render(<Probe game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />);
    await screen.findByText("playing");
    for (let i = 0; i < 3; i++) {
      await user.click(screen.getByRole("button", { name: "right" }));
      await user.click(screen.getByRole("button", { name: "next" }));
    }
    await act(async () => {});
    expect(text("phase")).toBe("done");
    expect(submitMiniGameScore).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).not.toHaveBeenCalled();
  });

  it("finish takes the page's own mistakes too (Match pairs' misses)", async () => {
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 4 } });
    const api = { current: null };
    render(<Probe expose={(g) => (api.current = g)} game="match_pairs" load={() => Promise.resolve([{ id: 9 }])} min={1} />);
    await screen.findByText("playing");
    const miss = { vocabulary_id: 2, prompt: "le pont", user_answer: "beach", correct_answer: "bridge", mistake_type: "meaning" };
    act(() => api.current.finish({ score: 8, total: 12 }, [miss, { ...miss, user_answer: "station" }]));
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes).toHaveBeenCalledWith("match_pairs", [miss]);
  });

  it("a failed save keeps the end, says nothing to the learner and logs only the kind of error", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 4 } });
    const failure = new TypeError("la gare");
    saveGameMistakes.mockRejectedValue(failure);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<Probe game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />);
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "wrong" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    await act(async () => {});
    expect(text("phase")).toBe("done");
    expect(text("xp")).toBe("4");
    expect(showToast).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].join(" ")).not.toContain("la gare");
    expect(warn.mock.calls[0]).toContain("TypeError");
    warn.mockRestore();
  });

  it("each round sends its own mistakes; Again starts clean", async () => {
    const user = userEvent.setup();
    submitMiniGameScore.mockResolvedValue({ data: { xp_earned: 0 } });
    let load = WORDS;
    render(<Probe game="missing_letter" load={() => Promise.resolve(load)} min={3} />);
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "wrong" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    load = OTHER;
    await user.click(screen.getByRole("button", { name: "again" }));
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "right" }));
    await user.click(screen.getByRole("button", { name: "finish" }));
    expect(saveGameMistakes).toHaveBeenCalledTimes(1);
    expect(saveGameMistakes.mock.calls[0][1].map((m) => m.vocabulary_id)).toEqual([1]);
  });

  it("a score that fails after leaving shows nothing", async () => {
    const user = userEvent.setup();
    const score = deferred();
    submitMiniGameScore.mockReturnValue(score.promise);
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>;
    }
    render(
      <MemoryRouter initialEntries={["/mini-games/word-scramble"]}>
        <Routes>
          <Route
            path="/mini-games/word-scramble"
            element={
              <>
                <Link to="/mini-games">Leave</Link>
                <Probe game="word_scramble" load={() => Promise.resolve(WORDS)} min={3} />
              </>
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText("playing");
    await user.click(screen.getByRole("button", { name: "finish" }));
    await user.click(screen.getByRole("link", { name: "Leave" }));
    expect(text("where")).toBe("/mini-games");
    await act(async () => score.reject(new Error("offline")));
    expect(showToast).not.toHaveBeenCalled();
    expect(text("where")).toBe("/mini-games");
  });
});

describe("useCountdown", () => {
  function Clock({ onEnd, seconds = 3, running = true, resetKey = 0 }) {
    const left = useCountdown({ seconds, running, onEnd, resetKey });
    return <p data-testid="left">{left}</p>;
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const tick = (ms = 1000) => act(() => vi.advanceTimersByTime(ms));

  it("counts down and ends once, outside state updates, even in StrictMode", () => {
    const onEnd = vi.fn();
    render(
      <StrictMode>
        <Clock onEnd={onEnd} />
      </StrictMode>,
    );
    expect(text("left")).toBe("3");
    tick();
    expect(text("left")).toBe("2");
    tick();
    tick();
    expect(text("left")).toBe("0");
    expect(onEnd).toHaveBeenCalledTimes(1);
    tick(5000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops when not running and when unmounted", () => {
    const onEnd = vi.fn();
    const { rerender, unmount } = render(<Clock onEnd={onEnd} running={false} />);
    expect(vi.getTimerCount()).toBe(0);
    tick(5000);
    expect(text("left")).toBe("3");
    rerender(<Clock onEnd={onEnd} running />);
    expect(vi.getTimerCount()).toBe(1);
    tick();
    expect(text("left")).toBe("2");
    rerender(<Clock onEnd={onEnd} running={false} />);
    expect(vi.getTimerCount()).toBe(0);
    rerender(<Clock onEnd={onEnd} running />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("with no time left, ends only while running", () => {
    const onEnd = vi.fn();
    const { rerender } = render(<Clock onEnd={onEnd} seconds={0} running={false} />);
    expect(onEnd).not.toHaveBeenCalled();
    rerender(<Clock onEnd={onEnd} seconds={0} running={false} resetKey={1} />);
    expect(onEnd).not.toHaveBeenCalled();
    rerender(<Clock onEnd={onEnd} seconds={0} running resetKey={1} />);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("starts again when its reset key changes", () => {
    const onEnd = vi.fn();
    const { rerender } = render(<Clock onEnd={onEnd} resetKey="0-0" />);
    tick(2000);
    expect(text("left")).toBe("1");
    rerender(<Clock onEnd={onEnd} resetKey="0-1" />);
    expect(text("left")).toBe("3");
    tick(2000);
    expect(text("left")).toBe("1");
    expect(onEnd).not.toHaveBeenCalled();
    tick();
    expect(onEnd).toHaveBeenCalledTimes(1);
    // After an end, a new key counts and ends again.
    rerender(<Clock onEnd={onEnd} resetKey="0-2" />);
    expect(text("left")).toBe("3");
    tick(3000);
    expect(onEnd).toHaveBeenCalledTimes(2);
  });
});

describe("GameShell", () => {
  const game = (phase, more = {}) => ({ phase, round: 0, retry: vi.fn(), ...more });

  function Board({ field = false }) {
    return (
      <ExerciseCard labelledBy="w">
        <p id="w">station</p>
        {field && <input autoFocus aria-label="letter" />}
        <button type="button">Skip</button>
      </ExerciseCard>
    );
  }

  const inRouter = (ui) => <MemoryRouter initialEntries={["/mini-games/word-scramble"]}>{ui}</MemoryRouter>;
  const shell = (g, props = {}) =>
    inRouter(
      <GameShell title="Word scramble" game={g} done={0} total={3} {...props}>
        <Board key={g.round} field={props.field} />
      </GameShell>,
    );

  it("shows the bar with Leave to the mini-games in every state", () => {
    const { rerender } = render(shell(game("loading")));
    const leave = () => screen.getByRole("link", { name: en.exercise.leave });
    expect(leave()).toHaveAttribute("href", "/mini-games");
    expect(screen.getByRole("heading", { level: 1, name: "Word scramble" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(en.miniGames.loading);

    rerender(shell(game("error")));
    expect(leave()).toHaveAttribute("href", "/mini-games");
    expect(screen.getByRole("alert")).toHaveTextContent(en.miniGames.loadError);
    expect(screen.getByRole("button", { name: en.common.retry })).toBeInTheDocument();

    rerender(shell(game("short")));
    expect(leave()).toHaveAttribute("href", "/mini-games");
    expect(screen.getByText(en.miniGames.short)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");

    rerender(shell(game("playing")));
    expect(leave()).toHaveAttribute("href", "/mini-games");
    expect(screen.getByRole("region", { name: "station" })).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
  });

  it("unavailable shows the coming card before any phase", () => {
    for (const phase of ["loading", "short", "playing"]) {
      const { unmount } = render(shell(game(phase), { unavailable: true }));
      expect(screen.getByText(en.common.comingSoonForEnglish)).toBeInTheDocument();
      expect(screen.getByText(en.miniGames.comingSoonLine)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByText(en.miniGames.short)).toBeNull();
      expect(screen.queryByText("station")).toBeNull();
      unmount();
    }
  });

  it("after Again the new round's card takes focus", () => {
    const { rerender } = render(shell(game("loading")));
    rerender(shell(game("playing")));
    // Never on the first load.
    expect(document.body).toHaveFocus();

    rerender(shell(game("loading", { round: 1 })));
    expect(document.body).toHaveFocus();
    rerender(shell(game("playing", { round: 1 })));
    expect(screen.getByRole("region", { name: "station" })).toHaveFocus();

    // Once: a later render of the same round leaves focus where it is.
    screen.getByRole("button", { name: "Skip" }).focus();
    rerender(shell(game("playing", { round: 1 })));
    expect(screen.getByRole("button", { name: "Skip" })).toHaveFocus();
  });

  it("after an Again that ends short, the notice card takes focus", () => {
    const { rerender } = render(shell(game("playing")));
    rerender(shell(game("loading", { round: 1 })));
    rerender(shell(game("short", { round: 1 })));
    expect(screen.getByRole("region", { name: en.miniGames.short })).toHaveFocus();
  });

  it("a first load that is short takes no focus", () => {
    const { rerender } = render(shell(game("loading")));
    rerender(shell(game("short")));
    expect(document.body).toHaveFocus();
  });

  it("after Again a field that took focus keeps it", () => {
    const { rerender } = render(shell(game("playing"), { field: true }));
    rerender(shell(game("loading", { round: 1 }), { field: true }));
    rerender(shell(game("playing", { round: 1 }), { field: true }));
    expect(screen.getByRole("textbox", { name: "letter" })).toHaveFocus();
  });

  it("after a Retry that works the card takes focus; after one that fails, the error line", async () => {
    const user = userEvent.setup();
    const failed = game("error");
    const { rerender, unmount } = render(shell(failed));
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(failed.retry).toHaveBeenCalledTimes(1);
    rerender(shell(game("loading")));
    rerender(shell(game("playing")));
    expect(screen.getByRole("region", { name: "station" })).toHaveFocus();
    unmount();

    const second = render(shell(game("error")));
    // A first load that fails takes no focus.
    expect(screen.getByRole("alert")).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    second.rerender(shell(game("loading")));
    second.rerender(shell(game("error")));
    expect(screen.getByRole("alert")).toHaveFocus();
  });
});

describe("GameTimer", () => {
  it("says the time left and announces ten seconds once", () => {
    const { rerender } = render(<GameTimer left={30} total={30} />);
    expect(screen.getByRole("timer")).toHaveTextContent("30 s left");
    const bar = screen.getByRole("progressbar", { name: "30 s left" });
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(screen.queryByText(en.miniGames.timer.tenLeft)).toBeNull();

    rerender(<GameTimer left={15} total={30} />);
    expect(screen.getByRole("progressbar", { name: "15 s left" })).toHaveAttribute("aria-valuenow", "50");
    rerender(<GameTimer left={10} total={30} />);
    const line = screen.getByText(en.miniGames.timer.tenLeft);
    expect(line).toHaveClass("sr-only");
    expect(line).toHaveAttribute("aria-live", "polite");
    rerender(<GameTimer left={9} total={30} />);
    expect(screen.getAllByText(en.miniGames.timer.tenLeft)).toHaveLength(1);
    expect(screen.getByText(en.miniGames.timer.tenLeft)).toBe(line);

    // A short timer never says it.
    rerender(<GameTimer left={10} total={10} />);
    expect(screen.queryByText(en.miniGames.timer.tenLeft)).toBeNull();
  });
});

describe("GameResults", () => {
  const results = [
    { item: WORDS[0], correct: true },
    { item: WORDS[1], correct: false },
    { item: WORDS[2], correct: true },
  ];
  const at = (ui) =>
    render(
      <MemoryRouter initialEntries={["/mini-games/word-scramble"]}>
        <Routes>
          <Route path="/mini-games/word-scramble" element={ui} />
        </Routes>
      </MemoryRouter>,
    );

  it("ends with the counts, the XP and each word; Again calls again", async () => {
    const user = userEvent.setup();
    const again = vi.fn();
    at(<GameResults game={{ right: 2, results, xp: 6, again }} extra={<p>Best streak: 2</p>} />);
    const end = screen.getByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText("2 of 3 right")).toBeInTheDocument();
    expect(within(end).getByText("1 to review")).toBeInTheDocument();
    expect(within(end).getByText("Best streak: 2")).toBeInTheDocument();
    expect(within(end).getByText("+6 XP earned")).toBeInTheDocument();

    const list = within(end).getByRole("list", { name: en.miniGames.results });
    expect(list.parentElement).toHaveClass("text-left");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const gare = within(rows[0]).getByText("la gare");
    expect(gare).toHaveAttribute("lang", "fr");
    expect(gare).toHaveClass("font-semibold");
    expect(within(rows[0]).getByText("station")).toBeInTheDocument();
    expect(within(rows[0]).getByText(en.exercise.feedback.right)).toHaveClass("sr-only");
    expect(within(rows[0]).getByText(en.exercise.feedback.right).parentElement).toHaveClass("text-ok");
    expect(within(rows[1]).getByText(en.exercise.feedback.wrong)).toHaveClass("sr-only");
    expect(within(rows[1]).getByText(en.exercise.feedback.wrong).parentElement).toHaveClass("text-fg");

    expect(screen.getByRole("link", { name: en.miniGames.back })).toHaveAttribute("href", "/mini-games");
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("takes a page's own total, summary and rows; no XP line without XP", () => {
    at(
      <GameResults
        game={{ right: 5, results, xp: 0, again: () => {} }}
        total={8}
        summary={<p>5 pairs in 12 moves</p>}
        renderResult={(r) => <span>{r.item.english}!</span>}
      />,
    );
    expect(screen.getByText("5 pairs in 12 moves")).toBeInTheDocument();
    expect(screen.queryByText(/right$/)).toBeNull();
    expect(screen.queryByText(/XP/)).toBeNull();
    expect(screen.getByText("bridge!")).toBeInTheDocument();
  });

  it("with no results and no XP, draws no list", () => {
    at(<GameResults game={{ right: 0, results: [], xp: null, again: () => {} }} total={4} />);
    expect(screen.getByText("0 of 4 right")).toBeInTheDocument();
    expect(screen.getByText("4 to review")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("the shared strings", () => {
  it("say it in French with tu, with the same keys", async () => {
    const keys = (o, p = "") =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(fr.miniGames).sort()).toEqual(keys(en.miniGames).sort());
    expect(JSON.stringify(fr.miniGames)).not.toMatch(/\b(vous|votre|vos)\b/i);
    expect(JSON.stringify([en.miniGames, fr.miniGames])).not.toMatch(/[\u2013\u2014]/);
    await i18n.changeLanguage("fr");
    render(<GameTimer left={12} total={30} />);
    expect(screen.getByRole("timer")).toHaveTextContent(fr.miniGames.timer.left.replace("{{count}}", "12"));
  });
});
