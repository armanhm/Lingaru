import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui/cx";
import { PlayIcon } from "../icons";
import { resolveMediaUrl } from "../../lib/media";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";

/**
 * A listening document's recording, played once, as in the exam: a play
 * button, a state ("1 écoute", "En cours", "Écouté") and a progress bar that
 * only shows (no pause, no seek). The play is spent once playback really
 * starts (the `playing` event): a load error or a refused start before that
 * offers a retry, and any error or stop after it ends the listen. An empty
 * `src` (a clip the server no longer has) says so and plays nothing; the
 * questions stay answerable. `played` starts it spent (a play already used in
 * this session). The button keeps focus when it turns off (aria-disabled).
 */
export function PlayOnceAudio({ src, onStarted, onEnded, played = false }) {
  const { t } = useTranslation();
  const url = resolveMediaUrl(src);
  const [state, setState] = useState(played ? "played" : "ready");
  const [share, setShare] = useState(played ? 1 : 0);
  const audioRef = useRef(null);
  // Playback really began: from here on the one listen is spent.
  const startedRef = useRef(played);
  const doneRef = useRef(played);

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  const canPlay = Boolean(url) && (state === "ready" || state === "failed");

  const finish = (heardToTheEnd) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (heardToTheEnd) setShare(1);
    setState("played");
    onEnded?.();
  };

  const play = () => {
    const audio = audioRef.current;
    if (!canPlay || !audio) return;
    if (state === "failed") audio.load();
    setState("playing");
    const started = audio.play();
    started?.catch?.(() => {
      if (!startedRef.current) setState("failed");
    });
  };

  const onPlaying = () => {
    if (startedRef.current) return;
    startedRef.current = true;
    setState("playing");
    onStarted?.();
  };

  const onError = () => {
    if (startedRef.current) finish(false);
    else setState("failed");
  };

  const onTimeUpdate = (event) => {
    const { currentTime, duration } = event.currentTarget;
    if (Number.isFinite(duration) && duration > 0) setShare(Math.min(1, currentTime / duration));
  };

  const label = !url ? t("examMode.audio.unavailable") : t(`examMode.audio.${state}`);

  return (
    <div className="rounded-md border border-exam-line bg-exam-frame p-4">
      <p className="text-small text-exam-ink-2">{t("examMode.audio.hint")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={play}
          aria-disabled={canPlay ? undefined : "true"}
          className={cx(
            BUTTON,
            canPlay
              ? "border-exam-accent bg-exam-accent text-white"
              : "cursor-not-allowed border-exam-line bg-exam-pane text-exam-ink-2",
          )}
        >
          <PlayIcon mono size={20} />
          {t("examMode.audio.play")}
        </button>
        <p aria-live="polite" className="min-w-0 flex-1 text-small font-medium text-exam-ink">
          {label}
        </p>
      </div>
      {url && (
        <>
          <div
            role="progressbar"
            aria-label={t("examMode.audio.progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
            className="mt-3 h-2 overflow-hidden rounded-full bg-exam-line"
          >
            <div className="h-full rounded-full bg-exam-accent" style={{ width: `${share * 100}%` }} />
          </div>
          {/* No controls: nothing to pause, seek or replay. */}
          <audio
            ref={audioRef}
            src={url}
            preload="auto"
            onPlaying={onPlaying}
            onEnded={() => finish(true)}
            onPause={(e) => startedRef.current && finish(e.currentTarget.ended)}
            onError={onError}
            onTimeUpdate={onTimeUpdate}
          />
        </>
      )}
    </div>
  );
}
