import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui/cx";

export const WARN_AT = 300;
export const BAD_AT = 60;

const stateOf = (seconds) => (seconds <= BAD_AT ? "bad" : seconds <= WARN_AT ? "warn" : "ok");

const mmss = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * The time left as mm:ss, or with `mode="elapsed"` the time spent, which has
 * no warning states. A paused clock says so in words. Colour is never alone: under 5 minutes and under
 * 1 minute the state is also a visually hidden phrase, and a polite live
 * region announces it when the state changes (not on an exact second, so a
 * throttled tab or a resume below 300 s still announces, and never twice).
 */
export function ExamTimer({ secondsLeft, mode = "countdown", paused = false, className }) {
  const { t } = useTranslation();
  const elapsed = mode === "elapsed";
  const state = elapsed ? "ok" : stateOf(secondsLeft ?? Infinity);
  const previous = useRef(state);
  const [announced, setAnnounced] = useState("");

  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    setAnnounced(state === "ok" ? "" : t(`examMode.timer.${state}`));
  }, [state, t]);

  if (secondsLeft == null) return null;

  return (
    <div className={cx("flex flex-col items-end leading-tight", className)}>
      <span className="text-caption text-exam-ink-2">
        {t(elapsed ? "examMode.timer.elapsed" : "examMode.timer.label")}
      </span>
      <span
        role="timer"
        className={cx(
          "rounded-md border-2 px-2 text-h3 font-semibold tabular-nums",
          state === "ok" && "border-exam-line text-exam-ink",
          state === "warn" && "border-exam-warn text-exam-warn",
          state === "bad" && "border-exam-bad text-exam-bad",
        )}
      >
        {mmss(secondsLeft)}
        {state !== "ok" && <span className="sr-only">{`, ${t(`examMode.timer.${state}`)}`}</span>}
      </span>
      {paused && <span className="text-caption font-medium text-exam-ink">{t("examMode.timer.paused")}</span>}
      <span role="status" aria-live="polite" className="sr-only">
        {announced}
      </span>
    </div>
  );
}
