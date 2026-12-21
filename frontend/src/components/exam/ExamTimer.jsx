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
 * The time left as mm:ss. Colour is never alone: under 5 minutes and under
 * 1 minute the state is also a visually hidden phrase, and a polite live
 * region announces it when the state changes (not on an exact second, so a
 * throttled tab or a resume below 300 s still announces, and never twice).
 */
export function ExamTimer({ secondsLeft, className }) {
  const { t } = useTranslation();
  const state = stateOf(secondsLeft);
  const previous = useRef(state);
  const [announced, setAnnounced] = useState("");

  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    setAnnounced(state === "ok" ? "" : t(`examMode.timer.${state}`));
  }, [state, t]);

  return (
    <div className={cx("flex flex-col items-end leading-tight", className)}>
      <span className="text-caption text-exam-ink-2">{t("examMode.timer.label")}</span>
      <span
        role="timer"
        className={cx(
          "text-h3 font-semibold tabular-nums",
          state === "ok" && "text-exam-ink",
          state === "warn" && "text-exam-warn",
          state === "bad" && "text-exam-bad",
        )}
      >
        {mmss(secondsLeft)}
        {state !== "ok" && <span className="sr-only">{`, ${t(`examMode.timer.${state}`)}`}</span>}
      </span>
      <span role="status" aria-live="polite" className="sr-only">
        {announced}
      </span>
    </div>
  );
}
