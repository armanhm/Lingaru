import { useEffect, useState } from "react";

/*
 * Numbers that move to their new values instead of jumping: the line that is
 * drawn, the compass that opens, the ring that fills. `values` is a list of
 * numbers; what comes back is where they are now. `from` is where they start
 * when the component appears; without it they are simply there. With reduced
 * motion, or where nothing can move, they are always simply there.
 */
const canMove = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

const ease = (p) => 1 - (1 - p) ** 3;
const now = (run) => run.to.map((v, i) => (run.from[i] ?? v) + (v - (run.from[i] ?? v)) * ease(run.progress));

export function useTween(values, { from = null, delay = 0, duration = 700 } = {}) {
  const key = values.join(" ");
  const start = (origin) => ({
    key,
    from: origin ?? values,
    to: values,
    progress: origin && origin.join(" ") !== key && canMove() ? 0 : 1,
  });
  const [run, setRun] = useState(() => start(from));
  if (run.key !== key) setRun(start(now(run)));

  const moving = run.progress < 1;
  useEffect(() => {
    if (!moving) return undefined;
    let begun = null;
    let frame = requestAnimationFrame(function step(time) {
      begun ??= time + delay;
      const progress = Math.min(1, Math.max(0, (time - begun) / duration));
      setRun((r) => (r.key === key ? { ...r, progress } : r));
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [moving, key, delay, duration]);

  return now(run);
}
