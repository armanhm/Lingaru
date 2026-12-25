import { useCallback, useEffect, useState } from "react";
import { getPractice, sendPractice } from "../../../api/core";
import { dropDraft } from "../../../lib/sessionDrafts";
import { trackSave } from "../../../lib/sessionSaves";

/*
 * The learner's answer to one writing or speaking item: null before one is
 * sent, then { id, status, given, mark }. While it is pending the server is
 * asked every 2 seconds; after 2 minutes the page stops asking and `stalled`
 * is true ("Marking pending"). A new mount (the sheet opened again) starts
 * asking again. `submit(sessionId, itemId, body)` sends { text } or
 * { skip: true } and keeps the stored answer the server returns, and the
 * item's draft (lib/sessionDrafts) is gone; it throws when the send fails (see
 * `sendErrorKey`). `initial` may also come later: an answer sent on an earlier
 * visit of the page and saved during this one.
 */

export const POLL_MS = 2000;
export const GIVE_UP_MS = 120000;

// The line to show for a failed send: a 400 is a text of the wrong length.
export function sendErrorKey(err) {
  return err?.response?.status === 400 ? "today.mark.lengthError" : "today.mark.sendError";
}

export function usePracticeAnswer(initial) {
  const [latest, setAnswer] = useState(null);
  const answer = latest ?? initial ?? null;
  // The id of the pending answer the page gave up on, if any.
  const [stalledId, setStalledId] = useState(null);
  const pendingId = answer?.status === "pending" ? answer.id : null;

  useEffect(() => {
    if (pendingId == null) return undefined;
    let live = true;
    let timer;
    const stop = () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(giveUp);
    };
    // A request still in flight when the time runs out is ignored.
    const giveUp = setTimeout(() => {
      stop();
      setStalledId(pendingId);
    }, GIVE_UP_MS);
    const poll = async () => {
      let data = null;
      try {
        ({ data } = await getPractice(pendingId));
      } catch {
        // A missed check is tried again until the time runs out.
      }
      if (!live) return;
      if (data?.answer) {
        if (data.answer.status !== "pending") {
          stop();
          setAnswer(data.answer);
          return;
        }
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return stop;
  }, [pendingId]);

  const submit = useCallback(async (sessionId, itemId, body) => {
    const { data } = await trackSave(sendPractice(sessionId, itemId, body));
    dropDraft(sessionId, itemId);
    setAnswer(data.answer);
  }, []);

  return { answer, stalled: pendingId != null && stalledId === pendingId, submit };
}

export default usePracticeAnswer;
