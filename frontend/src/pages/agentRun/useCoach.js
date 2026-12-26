import { useCallback, useEffect, useRef, useState } from "react";
import { changeCoachTopic, getCoachReason, getCoachSession, newCoachRound, startCoach } from "../../api/agents";
import { completeGrammarSession } from "../../api/grammar";

/*
 * The led session of Grammar Coach on an agent's page: what the learner does
 * with it, one step at a time, and the session as the server answers it.
 *
 * Each step that changes the thread (start, round, another point) counts as a
 * new run of the page (`runRef`): an answer that comes back after the learner
 * opened something else changes nothing. `onShow(session)` hears each session
 * to show. While a text of the coach is being written in another tab the server
 * says "starting", and the step is asked for again until it is there: every
 * step pressed twice gives the same row. While a typed message waits for its
 * reply (`held`) no step begins: it would replace the thread the reply belongs to.
 */

const ASK_AGAIN_MS = 2000;
// The server gives a text up after a minute, and the next request writes it.
const ASK_FOR_MS = 80000;
const REASON_FOR_MS = 20000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (err) => (err?.response?.status === 409 ? err.response.data?.code : null);

async function whenWritten(call, here, { forMs = ASK_FOR_MS, onWait } = {}) {
  for (let waited = 0; ; waited += ASK_AGAIN_MS) {
    try {
      return (await call()).data;
    } catch (err) {
      if (codeOf(err) !== "starting" || waited >= forMs || !here()) throw err;
    }
    onWait?.();
    await wait(ASK_AGAIN_MS);
  }
}

export default function useCoach({ runRef, held, onShow }) {
  const [session, setSession] = useState(null);
  // Counts what the server sent, so a round read again starts at its place.
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  // The step that failed, for Retry.
  const [failed, setFailed] = useState(null);
  // The run that keeps the page busy; 0 for none.
  const busyRef = useRef(0);
  // The session on screen, for what comes back after another one was opened.
  const shownRef = useRef(null);
  const heldRef = useRef(held);
  useEffect(() => {
    heldRef.current = held;
  }, [held]);

  const hold = useCallback((run) => {
    busyRef.current = run;
    setBusy(true);
  }, []);
  // Only the run that holds the page frees it, or any (no argument).
  const free = useCallback((run) => {
    if (run && busyRef.current !== run) return;
    busyRef.current = 0;
    setBusy(false);
  }, []);

  /** Shows `next` as the session, or none (null): the plan, or an ordinary session. */
  const show = useCallback((next) => {
    free();
    setFailed(null);
    shownRef.current = next;
    setSession(next);
    setTurn((n) => n + 1);
  }, [free]);

  const step = useCallback(async (call) => {
    if (busyRef.current || heldRef.current) return;
    setFailed(null);
    runRef.current += 1;
    const run = runRef.current;
    hold(run);
    const here = () => run === runRef.current;
    try {
      const next = await whenWritten(call, here);
      if (!here()) return;
      show(next);
      onShow(next);
    } catch {
      if (here()) setFailed({ call });
    } finally {
      free(run);
    }
  }, [runRef, onShow, show, hold, free]);

  const id = session?.conversation_id;
  const start = useCallback((topic) => step(() => startCoach(topic)), [step]);
  const open = useCallback((conversationId) => step(() => getCoachSession(conversationId)), [step]);
  const practise = useCallback(
    () => step(() =>
      newCoachRound(id).catch(async (err) => {
        // Another tab went to another point: reading the session writes a text given up.
        if (codeOf(err) !== "starting") throw err;
        await getCoachSession(id);
        return newCoachRound(id);
      })),
    [step, id],
  );
  const change = useCallback(
    (topic) => step(() =>
      changeCoachTopic(id, topic).catch((err) => {
        // Another tab began a round meanwhile: it goes on here.
        if (codeOf(err) !== "round_open") throw err;
        return getCoachSession(id);
      })),
    [step, id],
  );
  const retry = useCallback(() => failed && step(failed.call), [failed, step]);

  /** A session from the list, or null when it is an ordinary one. Shown by the page. */
  const find = useCallback(async (conversationId) => {
    const run = runRef.current;
    const here = () => run === runRef.current;
    try {
      const found = await whenWritten(() => getCoachSession(conversationId), here, { onWait: () => hold(run) });
      // Shown by the page, which frees it, or dropped: another one was picked since.
      if (!here()) free(run);
      return found;
    } catch (err) {
      free(run);
      if (err?.response?.status === 404) return null;
      throw err;
    }
  }, [runRef, hold, free]);

  /** The session read again. The thread stays as it is, unless another tab went on in it: to
      another point or round. */
  const refresh = useCallback(async () => {
    const { data } = await getCoachSession(id);
    const before = shownRef.current;
    if (before?.conversation_id !== id) return;
    const wentOn = before.topic?.id !== data.topic?.id || before.round?.session_id !== data.round?.session_id;
    show(data);
    if (wentOn && !heldRef.current) onShow(data);
  }, [id, show, onShow]);

  /** Saves the round's score and shows its end. Answers the points earned. */
  const roundId = session?.round?.session_id;
  const finish = useCallback(async () => {
    let earned = 0;
    try {
      earned = (await completeGrammarSession(roundId)).data.xp_earned ?? 0;
    } catch (err) {
      // 410: every question was removed since. The session makes room for a new round.
      if (err?.response?.status !== 410) throw err;
    }
    await refresh();
    return earned;
  }, [roundId, refresh]);

  /** Why an answer was wrong, in the coach's words; null when it has none. Never throws. */
  const reason = useCallback(async (itemId, here) => {
    try {
      return (await whenWritten(() => getCoachReason(id, itemId), here, { forMs: REASON_FOR_MS })).reason;
    } catch {
      return null;
    }
  }, [id]);

  return { session, turn, busy, held, failed: Boolean(failed), start, open, practise, change, retry, find, show, refresh, finish, reason };
}
