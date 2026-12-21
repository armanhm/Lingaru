import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { submitMiniGameScore } from "../../api/gamification";
import { useToast } from "../../contexts/ToastContext";

/*
 * One round of a mini-game: its items, one answer per item, the end and the
 * score, Again in place. Every game page uses it; the page keeps only its
 * board.
 *
 *   game     the name the score is sent under ("word_scramble", ...)
 *   load     () => Promise<items>; may be an inline arrow: the latest one is
 *            kept in a ref and called only on mount, on again() and on
 *            retry(), never because its identity changed
 *   min      fewer items than this is "short" (not enough to play)
 *   enabled  false: nothing is loaded or sent, the phase stays "loading"
 *            (a game the learner's language cannot play yet)
 *
 * Returns { phase, round, items, index, item, results, right, answered,
 * answer, next, finish, again, retry, xp }:
 *
 *   phase    "loading" | "error" | "short" | "playing" | "done"
 *   round    changes on again(); key the board by `${round}-${index}` so a
 *            new word starts clean
 *   results  { item, correct, ...extra }[] in answer order; right counts the
 *            correct ones (derived, never a separate counter)
 *   answer(correct, extra?)  records the current item once and returns
 *            true; a second call for the same item (a held key, a double
 *            click, a timer and a key in the same tick) returns false
 *   next()   the next item, or finish() after the last; a second call before
 *            the new item shows is ignored, and so is an answer then
 *   finish(score?)  once per round: the phase becomes "done" and the score
 *            is sent ({ score, total, moves? } if given, else right of the
 *            items; `moves` goes with it when given);
 *            xp is what it earned, a failure says so in a toast
 *   again()  a new round in place: results cleared, round changed, items
 *            asked for anew
 *   retry()  after "error", loads again
 *
 * The guards are refs checked in the handlers, never only state, so keys
 * faster than React's renders still count once. A load or a score that
 * settles after leaving the page, or after again() began a new round, is
 * dropped (a generation number): no state, no toast.
 */

// Calls `fn` and always gives a promise, even if it throws at once.
function attempt(fn) {
  try {
    return Promise.resolve(fn());
  } catch (error) {
    return Promise.reject(error);
  }
}

export function useMiniGame({ game, load, min, enabled = true }) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [phase, setPhaseState] = useState("loading");
  const [round, setRound] = useState(0);
  const [items, setItems] = useState([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState([]);
  const [answered, setAnswered] = useState(false);
  const [xp, setXp] = useState(null);

  // The latest options, read when a step runs, so the steps stay put.
  const latest = useRef({ game, load, min, enabled, t, showToast });
  useLayoutEffect(() => {
    latest.current = { game, load, min, enabled, t, showToast };
  });

  // The round as the handlers see it, ahead of React's renders.
  //   gen        bumped by each load and on unmount; a late answer from an
  //              older generation is dropped
  //   answered   `${round}-${index}` of the item already answered
  //   moving     next() ran and the new item has not shown yet
  const live = useRef({ gen: 0, phase: "loading", round: 0, items: [], index: 0, results: [], answered: null, moving: false });

  // The item on screen has changed: answers and next() apply to it now.
  useLayoutEffect(() => {
    live.current.moving = false;
  }, [index, round]);

  const setPhase = useCallback((next) => {
    live.current.phase = next;
    setPhaseState(next);
  }, []);

  const start = useCallback(() => {
    const gen = ++live.current.gen;
    attempt(() => latest.current.load()).then(
      (list) => {
        if (gen !== live.current.gen) return;
        const got = Array.isArray(list) ? list : [];
        live.current.items = got;
        setItems(got);
        setPhase(got.length < latest.current.min ? "short" : "playing");
      },
      () => {
        if (gen === live.current.gen) setPhase("error");
      },
    );
  }, [setPhase]);

  useEffect(() => {
    if (!enabled) return undefined;
    start();
    const now = live.current;
    return () => {
      now.gen += 1;
    };
  }, [enabled, start]);

  const answer = useCallback((correct, extra) => {
    const now = live.current;
    if (now.phase !== "playing" || now.moving) return false;
    const key = `${now.round}-${now.index}`;
    if (now.answered === key) return false;
    now.answered = key;
    now.results = [...now.results, { item: now.items[now.index], correct, ...extra }];
    setResults(now.results);
    setAnswered(true);
    return true;
  }, []);

  const finish = useCallback(
    (score) => {
      const now = live.current;
      if (now.phase !== "playing") return;
      setPhase("done");
      const right = now.results.filter((r) => r.correct).length;
      const gen = now.gen;
      // Match pairs also sends its moves (score.moves); the others send three values.
      const sent = [latest.current.game, score?.score ?? right, score?.total ?? now.items.length];
      if (score?.moves != null) sent.push(score.moves);
      attempt(() => submitMiniGameScore(...sent)).then(
        (res) => {
          if (gen === live.current.gen) setXp(res?.data?.xp_earned ?? 0);
        },
        () => {
          if (gen !== live.current.gen) return;
          const { t: tr, showToast: toast } = latest.current;
          toast(tr("miniGames.scoreNotSaved"), "error");
        },
      );
    },
    [setPhase],
  );

  const next = useCallback(() => {
    const now = live.current;
    if (now.phase !== "playing" || now.moving) return;
    if (now.index + 1 >= now.items.length) {
      finish();
      return;
    }
    now.moving = true;
    now.index += 1;
    setIndex(now.index);
    setAnswered(false);
  }, [finish]);

  const again = useCallback(() => {
    if (!latest.current.enabled) return;
    const now = live.current;
    now.round += 1;
    now.items = [];
    now.index = 0;
    now.results = [];
    now.answered = null;
    now.moving = false;
    setRound(now.round);
    setItems([]);
    setIndex(0);
    setResults([]);
    setAnswered(false);
    setXp(null);
    setPhase("loading");
    start();
  }, [setPhase, start]);

  const retry = useCallback(() => {
    if (live.current.phase !== "error") return;
    setPhase("loading");
    start();
  }, [setPhase, start]);

  return {
    phase,
    round,
    items,
    index,
    item: items[index] ?? null,
    results,
    right: results.filter((r) => r.correct).length,
    answered,
    answer,
    next,
    finish,
    again,
    retry,
    xp,
  };
}

export default useMiniGame;
