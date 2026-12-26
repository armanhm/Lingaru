import { useCallback, useEffect, useRef, useState } from "react";
import { getSendState } from "../api/assistant";
import { changeUnsent, dropUnsent, findUnsent, keepUnsent, learnerNow, nextUnsent } from "../lib/unsentChat";

const LOOK_AGAIN_MS = 3000;
// No answer, a gateway's, or "still being answered": the turn may be stored all the same.
const UNSURE = [409, 502, 504];

/*
 * The words of a chat page that were sent and not answered (lib/unsentChat.js).
 * `place` names the page and `input` is its field. A page whose field keeps
 * its words to itself (the Assistant's composer) gives what it starts with,
 * and the field then tells each change to `typed(text)`.
 *
 * When the page opens, a text left from before is handed to
 * `onBack(entry, atOnce)`, once it is sure that its turn was not stored; one
 * that was stored after all is dropped, and `onStored(conversationId)` hears
 * of it. While the server is still answering it, or cannot be asked, nothing
 * is offered. `atOnce` is false when that took more than one look. `settled`
 * says the first look is over: until then the page opens no chat by itself.
 * `restored` says that words came back this way and are not sent again yet.
 *
 * The page calls `begin(text, chat, level)` as it sends (no text for a
 * recording; `level` when the tutor's level was chosen, kept with the words),
 * then `answered(sent)` or `failed(sent, err, { here, heard })`; `here` says
 * the words are back in this field, whose changes are then kept too, and
 * `heard` is what a failed recording said. `failed` answers false when the
 * learner who sent it is no longer the one signed in, here or in another tab:
 * then nothing is kept, and the page puts nothing back.
 */
export default function useUnsentChat(place, input, { enabled = true, onBack, onStored }) {
  const [settledFor, setSettledFor] = useState(() => (enabled && nextUnsent(place) ? null : place));
  const [restoredFor, setRestoredFor] = useState(null);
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
        setRestoredFor(place);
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
  const typed = useCallback((input) => {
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
  }, []);
  useEffect(() => {
    typed(input);
  }, [typed, input]);

  const begin = useCallback(
    (text, chat, level = null) => {
      const sent = { id: null, chat, level, learner: learnerNow() };
      setRestoredFor(null);
      if (!text) return sent;
      sent.id = keepUnsent({ id: heldRef.current, place, text, chat, level });
      heldRef.current = null;
      return sent;
    },
    [place],
  );
  const answered = useCallback((sent) => dropUnsent(sent.id), []);
  const failed = useCallback(
    (sent, err, { here, heard = "" }) => {
      if (sent.learner !== learnerNow()) return false;
      const id = heard ? keepUnsent({ id: heldRef.current, place, text: heard, chat: sent.chat, level: sent.level }) : sent.id;
      const status = err.response?.status;
      if (status && !UNSURE.includes(status)) changeUnsent(id, { failed: true });
      if (here && id) heldRef.current = id;
      return true;
    },
    [place],
  );

  return { settled: settledFor === place, restored: restoredFor === place, begin, answered, failed, typed };
}
