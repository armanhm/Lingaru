import { useCallback, useEffect, useRef } from "react";
import { getMessageCorrections } from "../../api/assistant";

/*
 * Asks, a few seconds apart, where the check of one of the learner's
 * messages stands, until it is done or half a minute has passed. Only one
 * message is watched at a time: watch() drops the one before. `onResult`
 * hears (messageId, corrections) once, when the check is done; a failed
 * check, a message that is not checked, a failed request that leaves no time
 * and the give-up all stop quietly. stop() and unmounting end it, and an
 * answer that comes back after either is ignored.
 */

export const POLL_MS = 2500;
export const GIVE_UP_MS = 30000;

export default function useCorrectionsPoll(onResult) {
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  // Each watch is a run; a run that is no longer current does nothing more.
  const runRef = useRef(0);
  const timerRef = useRef(null);

  const stop = useCallback(() => {
    runRef.current += 1;
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const watch = useCallback(
    (messageId) => {
      stop();
      const run = runRef.current;
      const startedAt = Date.now();
      const current = () => runRef.current === run;

      const next = () => {
        // A request that failed or came back pending counts toward the time.
        if (Date.now() - startedAt + POLL_MS > GIVE_UP_MS) return;
        timerRef.current = setTimeout(tick, POLL_MS);
      };

      async function tick() {
        let data;
        try {
          ({ data } = await getMessageCorrections(messageId));
        } catch {
          if (current()) next();
          return;
        }
        if (!current()) return;
        if (data?.status === "done") {
          onResultRef.current?.(messageId, Array.isArray(data.corrections) ? data.corrections : []);
        } else if (data?.status === "pending") {
          next();
        }
        // "failed" or "" (not checked): nothing to wait for.
      }

      timerRef.current = setTimeout(tick, POLL_MS);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  return { watch, stop };
}
