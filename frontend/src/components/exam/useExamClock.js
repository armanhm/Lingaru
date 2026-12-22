import { useEffect, useState } from "react";
import { useDeadline } from "./useDeadline";

const arrive = () => {
  const device = Date.now();
  return { arrived: device, now: device };
};

/**
 * The exam's clock from the server's body (start, resume, or a pause or
 * unpause reply). Timed and running, it counts down to the deadline. Paused,
 * it stands still on what the server said. Untimed, it counts the time spent:
 * the server's figure plus the device seconds since the body arrived.
 * `seconds` is null while there is no body. A paused clock never expires.
 */
export function useExamClock(clock) {
  const paused = Boolean(clock?.paused);
  const untimed = clock?.timed === false;
  const counting = untimed && !paused;
  const serverNow = clock?.server_now;

  const countdown = useDeadline(untimed || paused ? undefined : clock?.deadline_at, serverNow);

  const [since, setSince] = useState(arrive);
  const [seen, setSeen] = useState(serverNow);
  if (seen !== serverNow) {
    setSeen(serverNow);
    setSince(arrive());
  }

  const { arrived } = since;
  useEffect(() => {
    if (!counting) return undefined;
    const tick = () => setSince((s) => ({ arrived: s.arrived, now: Date.now() }));
    const id = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [arrived, counting]);

  if (untimed) {
    const spent = clock.elapsed_seconds;
    const running = counting ? Math.floor((since.now - arrived) / 1000) : 0;
    return { mode: "elapsed", seconds: spent + running, expired: false, paused };
  }
  if (paused) {
    return { mode: "countdown", seconds: clock.remaining_seconds, expired: false, paused };
  }
  return { mode: "countdown", seconds: countdown.secondsLeft, expired: countdown.expired, paused };
}
