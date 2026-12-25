import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { useSky } from "../../contexts/SkyContext";
import { greetingKey } from "../../lib/sky";
import { cx } from "../ui";

const CLOCK_MS = 60 * 1000;

/*
 * The top of Today: a greeting that follows the day ("Good morning", or
 * "Welcome back" once the session is started, then "Good afternoon" and
 * "Good evening" with the live phase of the sky: the real clock and the city's
 * sun times, never the look pinned by "Always day" or "Always night"), with the learner's first name when
 * it is known, and one line under it. The clock is read again every minute,
 * so a page left open turns to the afternoon at noon. The heading is not in
 * the tab order, but the page can move focus to it through `ref` (after a
 * retry).
 */
export function TodayGreeting({ started = false, line, lineClass, ref }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const phase = useSky()?.livePhase;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  const name = (user?.first_name || "").trim();
  const greeting = t(greetingKey(now, phase, started), name ? { name, context: "name" } : {});

  return (
    <div className="min-w-0">
      <h1
        ref={ref}
        tabIndex={-1}
        className="m-0 break-words text-[2.25rem] font-semibold leading-[1.05] tracking-[-0.02em] text-fg [overflow-wrap:anywhere] focus:outline-hidden sm:text-[2.75rem]"
      >
        {greeting}
      </h1>
      {line ? <p className={cx("m-0 mt-2 max-w-[64ch] text-balance text-body-lg text-fg", lineClass)}>{line}</p> : null}
    </div>
  );
}

export default TodayGreeting;
