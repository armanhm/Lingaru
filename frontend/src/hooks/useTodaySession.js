import { useCallback, useEffect, useRef, useState } from "react";
import { answerToday, getToday, listFollowUps, sendFeedback } from "../api/core";
import { sessionDay } from "../lib/sessionDay";
import { savesEnded, trackSave } from "../lib/sessionSaves";

// How often the first page checks that the day has not turned.
const CLOCK_MS = 60 * 1000;

/*
 * Today's session (GET /core/today/) and what the learner does with it, for
 * the two pages that show it:
 *
 * - the session page, with `open: true`: only this counts as opening the
 *   session. The session it loaded stays under the learner until they leave,
 *   also when the day turns at 03:00: the server takes answers to it by its id.
 * - the first page, without `open`: it only reads. It reads again, quietly,
 *   when answers sent just before leaving the session page are saved, and
 *   when the day turns while it is open. A quiet reading that fails keeps
 *   what is on screen.
 *
 * `session` is null while it loads or when it `failed`; `retry` asks again.
 * Each reading gives a new `session` object, so the first page can load its
 * other numbers again with it. The rest is for the session page:
 * - `answer(item, value)` sends one answer and puts its correction in the
 *   session; it throws when the send fails. `answeredHere` holds the ids
 *   answered on this visit, which the pen marks.
 * - `practiceAnswered(itemId, answer)` hears of a writing or speaking answer
 *   (sent, marked or skipped).
 * - `feedback(kind, extra)` sends feedback, one after another.
 * - `interestsDone()` puts the interests strip away.
 * - `followUps`, `followUpsLeft`, `setFollowUpsLeft`: the session's follow-up
 *   questions, loaded once, and how many are left today.
 */
export function useTodaySession({ open = false } = {}) {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [answeredHere, setAnsweredHere] = useState(() => new Set());
  const [followUps, setFollowUps] = useState([]);
  const [followUpsLeft, setFollowUpsLeft] = useState(null);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let live = true;
    getToday({ open }).then(
      (res) => {
        if (!live) return;
        setFailed(false);
        setSession(res.data);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [open, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setSession(null);
    setAttempt((a) => a + 1);
  }, []);

  useEffect(() => {
    if (open) return undefined;
    let live = true;
    const readAgain = () => {
      if (live) setAttempt((a) => a + 1);
    };
    savesEnded()?.then(readAgain);

    let day = sessionDay();
    const check = () => {
      const now = sessionDay();
      if (now === day || document.visibilityState === "hidden") return;
      day = now;
      readAgain();
    };
    const timer = setInterval(check, CLOCK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [open]);

  const sessionId = session?.id;
  useEffect(() => {
    if (!open || !sessionId) return undefined;
    let live = true;
    listFollowUps("daily", sessionId)
      .then((res) => {
        if (!live) return;
        setFollowUps(res.data.followups || []);
        setFollowUpsLeft(res.data.remaining);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, sessionId]);

  const practiceAnswered = useCallback((itemId, practiceAnswer) => {
    setSession((s) => {
      if (!s?.practice?.some((p) => p.id === itemId && p.answer !== practiceAnswer)) return s;
      return { ...s, practice: s.practice.map((p) => (p.id === itemId ? { ...p, answer: practiceAnswer } : p)) };
    });
  }, []);

  const answer = async (item, value) => {
    const { data } = await trackSave(answerToday(session.id, item.id, value));
    setSession((s) => ({
      ...s,
      article:
        s.article && Array.isArray(data.key_vocabulary)
          ? { ...s.article, key_vocabulary: data.key_vocabulary }
          : s.article,
      items: s.items.map((it) =>
        it.id === item.id
          ? {
              ...it,
              answer: {
                given: value,
                correct: data.correct,
                expected: data.expected,
                explanation: data.explanation,
                helped: Boolean(data.helped),
                ...(data.spelling ? { spelling: data.spelling } : {}),
                ...(data.trap_title ? { trap_title: data.trap_title } : {}),
              },
            }
          : it,
      ),
    }));
    setAnsweredHere((ids) => new Set(ids).add(item.id));
  };

  // The new state always comes from the response, never from a guess.
  // Calls run one after another, so responses apply in the order sent.
  const feedback = (kind, extra) => {
    const run = queue.current.then(async () => {
      const { data } = await sendFeedback(session.id, kind, extra);
      setSession((s) => ({ ...s, feedback: data }));
    });
    queue.current = run.catch(() => {});
    return run;
  };

  const interestsDone = useCallback(() => {
    setSession((s) => ({ ...s, interests_set: true }));
  }, []);

  return {
    session,
    failed: failed && !session,
    retry,
    answer,
    answeredHere,
    practiceAnswered,
    feedback,
    interestsDone,
    followUps,
    followUpsLeft,
    setFollowUpsLeft,
  };
}
