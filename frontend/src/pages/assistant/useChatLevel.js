import { useCallback, useEffect, useRef, useState } from "react";
import { getAutomaticLevel } from "../../api/assistant";

export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

/*
 * The level the tutor speaks at in the chat that is open (#127), for learners
 * of French (`enabled`): the one of their daily sessions, or the one they
 * chose for this chat. `shown` is what the next message is answered at, null
 * while the automatic level is not known (then there is no button).
 *
 * A choice waits in its chat until an answer there has it, also while another
 * chat is shown. One made in a new chat waits under the id null, and goes when
 * the learner opens another chat instead.
 *
 * `toSend()` is the choice for the next message: "" for back to automatic, null
 * when there is no news. It is read as the message goes, as a recording is sent
 * by a render that may be old. `opened(id, level)` tells of the chat now shown
 * and the choice the server has for it; `first`: the page opened it by itself,
 * and what the learner pressed until then counts as steps from that chat's own
 * level. `answered(id, level, from)` tells of an answer in chat `id`, `from`
 * null when it began the chat shown. Only an answer with the same level settles
 * a choice: one that was on its way before the learner pressed leaves it for
 * the next. `failed(id, choice)` gives back what a send that failed took along,
 * unless there is a newer one.
 */
export default function useChatLevel({ enabled }) {
  const [automaticLevel, setAutomaticLevel] = useState(null);
  // `kept` is the choice the server has for the chat ("" when automatic),
  // `choice` the one it has not confirmed yet (null when there is none).
  const [chat, setChat] = useState({ kept: "", choice: null });
  // The same for calls from an older render.
  const automaticRef = useRef(null);
  const shownRef = useRef({ id: null, kept: "" });
  const waitingRef = useRef(new Map()); // chat id -> choice

  const show = useCallback((id, kept) => {
    shownRef.current = { id, kept };
    setChat({ kept, choice: waitingRef.current.get(id) ?? null });
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let left = false;
    getAutomaticLevel()
      .then((res) => {
        if (left || !LEVELS.includes(res.data?.automatic)) return;
        automaticRef.current = res.data.automatic;
        setAutomaticLevel(res.data.automatic);
      })
      .catch(() => {}); // the chat works without the button
    return () => {
      left = true;
    };
  }, [enabled]);

  const toSend = useCallback(() => waitingRef.current.get(shownRef.current.id) ?? null, []);
  // "" is the automatic level.
  const indexOf = (level) => LEVELS.indexOf(level || automaticRef.current);
  const choose = (choice) => {
    const { id, kept } = shownRef.current;
    waitingRef.current.set(id, choice);
    show(id, kept);
  };
  const step = (by) => {
    const next = LEVELS[indexOf(toSend() ?? shownRef.current.kept) + by];
    if (next) choose(next);
  };

  const opened = useCallback((id, level, { first = false } = {}) => {
    const waiting = waitingRef.current;
    const pressed = first && shownRef.current.id === null ? waiting.get(null) : null;
    waiting.delete(null);
    const kept = level || "";
    if (pressed) {
      const steps = indexOf(pressed) - indexOf("");
      const index = indexOf(waiting.get(id) ?? kept) + steps;
      if (steps) waiting.set(id, LEVELS[Math.min(Math.max(index, 0), LEVELS.length - 1)]);
    }
    show(id, kept);
  }, [show]);
  const answered = useCallback((id, level, from = id) => {
    const waiting = waitingRef.current;
    const began = from === null && shownRef.current.id === null;
    if (began && waiting.has(null)) waiting.set(id, waiting.get(null));
    if (began) waiting.delete(null);
    if (level != null && waiting.get(id) === level) waiting.delete(id);
    if (began || shownRef.current.id === id) show(id, level ?? shownRef.current.kept);
  }, [show]);
  const failed = useCallback((id, choice) => {
    const { id: shownId, kept } = shownRef.current;
    if (choice == null || waitingRef.current.has(id) || (id === null && shownId !== null)) return;
    waitingRef.current.set(id, choice);
    if (id === shownId) show(id, kept);
  }, [show]);

  const chosen = chat.choice ?? chat.kept;
  return {
    shown: enabled && automaticLevel ? chosen || automaticLevel : null,
    chosen: Boolean(chosen),
    toSend,
    simpler: () => step(-1),
    harder: () => step(1),
    automatic: () => choose(""),
    opened,
    answered,
    failed,
  };
}
