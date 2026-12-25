import { useCallback, useEffect, useRef, useState } from "react";
import { answerToday, getToday, listFollowUps, sendFeedback } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import { sessionDay } from "../lib/sessionDay";
import { keepOnlyDraftsOf } from "../lib/sessionDrafts";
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
 *   Answers sent on an earlier visit and still on their way join it once they
 *   are saved.
 * - the first page, without `open`: it only reads. It reads again, quietly,
 *   when answers sent just before leaving the session page are saved, and
 *   when the day turns (on the learner's clock) while it is open. A quiet
 *   reading that fails keeps what is on screen; the day counts as turned only
 *   once a reading of it succeeds, so the next check tries again.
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
// The session on screen with the answers a later reading of it holds; what the
// page already has stays.
function withStored(session, stored) {
  if (!session || session.id !== stored.id) return session;
  const join = (list, from) =>
    list?.map((it) => (it.answer ? it : { ...it, answer: from?.find((other) => other.id === it.id)?.answer ?? it.answer }));
  return {
    ...session,
    article: session.article && stored.article ? { ...session.article, key_vocabulary: stored.article.key_vocabulary } : session.article,
    items: join(session.items, stored.items),
    practice: join(session.practice, stored.practice),
  };
}

export function useTodaySession({ open = false } = {}) {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [answeredHere, setAnsweredHere] = useState(() => new Set());
  const [followUps, setFollowUps] = useState([]);
  const [followUpsLeft, setFollowUpsLeft] = useState(null);
  const queue = useRef(Promise.resolve());
  const zone = useAuth().user?.timezone;
  // The learner's day of the last reading that succeeded, and whether one is on its way.
  const dayRead = useRef(null);
  const reading = useRef(false);
  const zoneNow = useRef(zone);
  useEffect(() => {
    zoneNow.current = zone;
  }, [zone]);

  useEffect(() => {
    let live = true;
    const day = sessionDay(Date.now(), zoneNow.current);
    const saves = open ? savesEnded() : null;
    reading.current = true;
    const first = getToday({ open }).then(
      (res) => {
        if (!live) return false;
        reading.current = false;
        dayRead.current = day;
        keepOnlyDraftsOf(res.data.id);
        setFailed(false);
        setSession(res.data);
        return true;
      },
      () => {
        if (!live) return false;
        reading.current = false;
        setFailed(true);
        return false;
      },
    );
    if (saves) {
      Promise.all([first, saves])
        .then(([loaded]) => (live && loaded ? getToday() : null))
        .then((res) => {
          if (live && res) setSession((s) => withStored(s, res.data));
        })
        .catch(() => {});
    }
    return () => {
      live = false;
      reading.current = false;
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

    const check = () => {
      if (dayRead.current === null || reading.current || document.visibilityState === "hidden") return;
      if (sessionDay(Date.now(), zoneNow.current) !== dayRead.current) readAgain();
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
                // The answer that counts: one sent earlier wins over this one.
                given: data.given ?? value,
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
