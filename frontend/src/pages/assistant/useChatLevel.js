import { useCallback, useEffect, useRef, useState } from "react";
import { getAutomaticLevel } from "../../api/assistant";

export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

/*
 * The level the tutor speaks at in the chat that is open (#127), for learners
 * of French (`enabled`): the one of their daily sessions, or the one they
 * chose for this chat. `shown` is what the next message is answered at, null
 * while the automatic level is not known (then there is no button).
 *
 * A choice goes with the next message: `toSend()` is it, "" for back to
 * automatic, null when there is no news. It is read as the message goes, as a
 * recording is sent by a render that may be old. `opened(level)` tells of the
 * chat now shown and the choice it keeps (`carry`: the page opened it by
 * itself, and a choice made while it did goes with it), `reread(level)` of the
 * same chat read anew, `answered(level)` of an answer in it. Only an answer
 * with the same level settles a choice: one that was on its way before the
 * learner pressed leaves it for the next. `failed(choice)` gives back what a
 * send that failed took along, unless there is a newer one.
 */
export default function useChatLevel({ enabled }) {
  const [automaticLevel, setAutomaticLevel] = useState(null);
  // `kept` is the choice the server has for the chat ("" when automatic),
  // `choice` the one it has not confirmed yet (null when there is none).
  const [chat, setChat] = useState({ kept: "", choice: null });
  const chatRef = useRef(chat);
  const change = useCallback((next) => {
    chatRef.current = next;
    setChat(next);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let left = false;
    getAutomaticLevel()
      .then((res) => {
        if (!left && LEVELS.includes(res.data?.automatic)) setAutomaticLevel(res.data.automatic);
      })
      .catch(() => {}); // the chat works without the button
    return () => {
      left = true;
    };
  }, [enabled]);

  const choose = useCallback((choice) => change({ ...chatRef.current, choice }), [change]);
  const step = (by) => {
    const { kept, choice } = chatRef.current;
    const next = LEVELS[LEVELS.indexOf((choice ?? kept) || automaticLevel) + by];
    if (next) choose(next);
  };

  const opened = useCallback((level, { carry = false } = {}) => {
    change({ kept: level || "", choice: carry ? chatRef.current.choice : null });
  }, [change]);
  const reread = useCallback((level) => change({ ...chatRef.current, kept: level || "" }), [change]);
  const failed = useCallback((choice) => {
    if (chatRef.current.choice == null) choose(choice);
  }, [choose]);
  const answered = useCallback((level) => {
    if (level == null) return;
    const { choice } = chatRef.current;
    change({ kept: level, choice: choice === level ? null : choice });
  }, [change]);
  const toSend = useCallback(() => chatRef.current.choice, []);

  const chosen = chat.choice ?? chat.kept;
  return {
    shown: enabled && automaticLevel ? chosen || automaticLevel : null,
    chosen: Boolean(chosen),
    toSend,
    simpler: () => step(-1),
    harder: () => step(1),
    automatic: () => choose(""),
    opened,
    reread,
    answered,
    failed,
  };
}
