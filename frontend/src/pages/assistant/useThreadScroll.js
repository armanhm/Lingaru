import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/*
 * Where the thread stands as it changes. `messagesEndRef` goes under the last
 * message and `earlierRef` on the button that asks for earlier ones;
 * `keepPosition()` is called just before those are put in.
 */
export default function useThreadScroll(messageCount, loading, shownThread) {
  const messagesEndRef = useRef(null);
  const earlierRef = useRef(null);
  // The thread's height and position before earlier messages go in on top,
  // so the learner stays on the message they were reading.
  const keepPositionRef = useRef(null);
  const keepPosition = useCallback(() => {
    const scroller = earlierRef.current?.closest("[data-chat-thread]");
    if (scroller) {
      keepPositionRef.current = { thread: scroller, top: scroller.scrollTop, height: scroller.scrollHeight };
    }
  }, []);

  const scrollToBottom = () =>
    messagesEndRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
  // Earlier messages put in on top keep the reading position: the thread
  // moves down by what they added, before the page is painted.
  useLayoutEffect(() => {
    const kept = keepPositionRef.current;
    if (!kept) return;
    kept.thread.scrollTop = kept.top + (kept.thread.scrollHeight - kept.height);
    kept.done = true;
  }, [messageCount]);
  // A new message, the tutor starting to write or a conversation opened
  // scrolls the thread down; a message that changes in place (its
  // corrections arriving or going, its id) does not, nor do earlier ones.
  useEffect(() => {
    if (keepPositionRef.current?.done) {
      keepPositionRef.current = null;
      return;
    }
    scrollToBottom();
  }, [messageCount, loading, shownThread]);

  return { messagesEndRef, earlierRef, keepPosition };
}
