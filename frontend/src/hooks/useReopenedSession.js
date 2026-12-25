import { useCallback, useEffect, useState } from "react";
import { dropHeldSession, heldSession } from "../lib/heldSession";

/**
 * A grammar or exam practice session for its page: the one just started in this tab
 * (lib/heldSession), else the server's (`load(id)`, which answers `{ data }`; keep it
 * stable).
 *
 * `status`: "loading", "ready" (`data`: the session, or `{ completed: true, result }`),
 * "old" (`data`: what a new one needs; it was begun before the server kept its questions),
 * "gone" (finished with, unknown or not the learner's) or "failed" (try again).
 * `reload` asks the server again: after a failure, or when the server says the session
 * moved on without this tab. `turn` counts these.
 */
export function useReopenedSession(kind, id, load) {
  const [state, setState] = useState(() => {
    const data = heldSession(kind, id);
    return { status: data ? "ready" : "loading", data, turn: 0 };
  });
  const { status, turn } = state;

  // Shown now: from here on only the server knows what is answered.
  useEffect(() => dropHeldSession(kind, id), [kind, id]);

  useEffect(() => {
    if (status !== "loading") return undefined;
    let live = true;
    const settle = (next) => live && setState((s) => ({ ...s, ...next }));
    load(id)
      .then(({ data }) => settle({ status: "ready", data }))
      .catch((err) => {
        const { status: code, data } = err?.response ?? {};
        if (code === 410) settle({ status: "old", data });
        else settle({ status: code === 404 || code === 400 ? "gone" : "failed", data: null });
      });
    return () => {
      live = false;
    };
  }, [status, turn, id, load]);

  const reload = useCallback(() => {
    setState((s) => ({ status: "loading", data: null, turn: s.turn + 1 }));
  }, []);

  return { ...state, reload };
}
