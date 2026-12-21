import { useEffect, useState } from "react";

const readClock = (serverNow) => {
  const device = Date.now();
  // How far the device clock runs ahead of the server's (negative when behind).
  return { offset: Date.parse(serverNow) - device, now: device };
};

/**
 * The seconds left until the server's deadline. The device clock is trusted
 * only for how much time passes: the offset between `serverNow` and the device
 * is taken once per (deadlineAt, serverNow), so a wrong device clock cannot
 * lengthen or shorten the test. Ticks each second and again when the tab
 * becomes visible; `secondsLeft` never goes below 0.
 */
export function useDeadline(deadlineAt, serverNow) {
  const [clock, setClock] = useState(() => readClock(serverNow));
  const [seen, setSeen] = useState({ deadlineAt, serverNow });

  // A resume brings a fresh pair: take a fresh offset (adjusting state while
  // rendering, the documented way to reset state when a prop changes).
  if (seen.deadlineAt !== deadlineAt || seen.serverNow !== serverNow) {
    setSeen({ deadlineAt, serverNow });
    setClock(readClock(serverNow));
  }

  const { offset } = clock;
  useEffect(() => {
    const tick = () => setClock((c) => ({ offset: c.offset, now: Date.now() }));
    const id = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [offset]);

  const msLeft = Date.parse(deadlineAt) - (clock.now + clock.offset);
  const secondsLeft = Math.max(0, Math.ceil(msLeft / 1000));
  return { secondsLeft, expired: secondsLeft === 0 };
}
