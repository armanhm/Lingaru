import { useTranslation } from "react-i18next";
import { ProgressBar } from "../ui/ProgressBar";

/*
 * The time left on a mini-game's word, in its card: "12 s left" and a thin
 * bar, as a timer (role="timer" is not announced each second). A visually
 * hidden polite line says "Ten seconds left" when `left` first reaches 10,
 * and keeps saying nothing more until the timer starts over; a timer of ten
 * seconds or less never says it. `left` comes from useCountdown.
 */
export function GameTimer({ left, total }) {
  const { t } = useTranslation();
  const text = t("miniGames.timer.left", { count: left });
  const tenLeft = total > 10 && left <= 10;

  return (
    <div>
      <div role="timer" className="flex items-center gap-3">
        <span className="shrink-0 text-small tabular-nums text-fg-2">{text}</span>
        <ProgressBar value={total > 0 ? left / total : 0} label={text} className="min-w-10 flex-1" />
      </div>
      <p className="sr-only" aria-live="polite">
        {tenLeft ? t("miniGames.timer.tenLeft") : ""}
      </p>
    </div>
  );
}

export default GameTimer;
