import { useEffect, useLayoutEffect, useRef, useState } from "react";

/*
 * A countdown in whole seconds for a mini-game: returns `left`.
 *
 *   seconds   where it starts, and starts again
 *   running   it counts only while true (one setInterval, cleared when it
 *             stops, when it reaches 0 and on unmount)
 *   onEnd     runs once when `left` reaches 0 while running (a count that
 *             starts at 0 ends only once it runs), from an effect, never inside
 *             a state updater (an updater may run twice; an effect after a
 *             change runs once, StrictMode or not). The latest onEnd is
 *             called, so it may read the page's current state.
 *   resetKey  when it changes, `left` is back at `seconds` and it may end
 *             again (a page passes its `${round}-${index}`)
 */
export function useCountdown({ seconds, running, onEnd, resetKey }) {
  const [left, setLeft] = useState(seconds);
  // Each reset is a new count, so the same key coming back still restarts.
  const [count, setCount] = useState(0);
  const [key, setKey] = useState(resetKey);
  if (!Object.is(key, resetKey)) {
    setKey(resetKey);
    setLeft(seconds);
    setCount((c) => c + 1);
  }

  const onEndRef = useRef(onEnd);
  useLayoutEffect(() => {
    onEndRef.current = onEnd;
  });

  const ticking = running && left > 0;
  useEffect(() => {
    if (!ticking) return undefined;
    const id = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => clearInterval(id);
  }, [ticking, count]);

  // The count that already ended, so its end runs once.
  const endedRef = useRef(-1);
  useEffect(() => {
    if (!running || left > 0 || endedRef.current === count) return;
    endedRef.current = count;
    onEndRef.current?.();
  }, [running, left, count]);

  return left;
}

export default useCountdown;
