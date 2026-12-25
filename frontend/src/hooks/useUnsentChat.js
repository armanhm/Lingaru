import { useCallback, useEffect, useRef, useState } from "react";
import { getSendState } from "../api/assistant";
import { changeUnsent, dropUnsent, findUnsent, keepUnsent, nextUnsent } from "../lib/unsentChat";

const LOOK_AGAIN_MS = 3000;
// No answer, a gateway's, or "still being answered": the turn may be stored all the same.
const UNSURE = [409, 502, 504];

/*
 * The words of a chat page that were sent and not answered (lib/unsentChat.js).
 * `place` names the page and `input` is its field.
 *
 * When the page opens, a text left from before is handed to
 * `onBack(entry, atOnce)`, once it is sure that its turn was not stored; one
 * that was stored after all is dropped, and `onStored(conversationId)` hears
 * of it. While the server is still answering it, or cannot be asked, nothing
 * is offered. `atOnce` is false when that took more than one look. `settled`
 * says the first look is over: until then the page opens no chat by itself.
 *
 * The page calls `begin(text, chat)` as it sends, then `answered(id)` or
 * `failed(id, err, { here })`; `here` says the words are back in this field,
 * whose changes are then kept too.
 */
export default function useUnsentChat(place, input, { enabled = true, onBack, onStored }) {
  const [settledFor, setSettledFor] = useState(() => (enabled && nextUnsent(place) ? null : place));
  // The entry whose words are in the field.
  const heldRef = useRef(null);
  const shownRef = useRef(input);
  const callbacks = useRef({ onBack, onStored });
  useEffect(() => {
    callbacks.current = { onBack, onStored };
  });

  useEffect(() => {
    heldRef.current = null;
    const id = enabled ? nextUnsent(place)?.id : null;
    if (!id) return undefined;
    let left = false;
    let timer = null;
    let atOnce = true;

    async function look() {
      let state = null;
      try {
        // Read anew each time: this browser's own request may have ended.
        const entry = findUnsent(id);
        if (!entry) state = { status: "stored" };
        else if (entry.failed || !entry.key) state = { status: "unknown" };
        else state = (await getSendState(entry.key)).data;
      } catch {
        // Cannot be asked: it stays kept for another time.
      }
      await null; // never in the effect itself, which strict mode runs twice
      if (left) return;
      const entry = findUnsent(id);
      if (state?.status === "stored") {
        dropUnsent(id);
        callbacks.current.onStored?.(state.conversation_id ?? null);
      } else if (state?.status === "unknown" && entry) {
        heldRef.current = id;
        callbacks.current.onBack(entry, atOnce);
      } else if (state) {
        timer = setTimeout(look, LOOK_AGAIN_MS);
      }
      atOnce = false;
      setSettledFor(place);
    }
    look();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [place, enabled]);

  // What the learner makes of the words given back is what is kept: other
  // words were never sent, and an emptied field leaves nothing.
  useEffect(() => {
    const changed = shownRef.current !== input;
    shownRef.current = input;
    const id = heldRef.current;
    if (!changed || !id) return;
    if (!input.trim()) {
      dropUnsent(id);
      heldRef.current = null;
    } else if (findUnsent(id)?.text !== input) {
      changeUnsent(id, { text: input, failed: true });
    }
  }, [input]);

  const begin = useCallback(
    (text, chat) => {
      const id = keepUnsent({ id: heldRef.current, place, text, chat });
      heldRef.current = null;
      return id;
    },
    [place],
  );
  const answered = useCallback((id) => dropUnsent(id), []);
  const failed = useCallback((id, err, { here }) => {
    const status = err.response?.status;
    if (status && !UNSURE.includes(status)) changeUnsent(id, { failed: true });
    if (here) heldRef.current = id;
  }, []);

  return { settled: settledFor === place, begin, answered, failed };
}
