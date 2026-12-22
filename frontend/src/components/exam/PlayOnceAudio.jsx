import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui/cx";
import { PlayIcon } from "../icons";
import { resolveMediaUrl } from "../../lib/media";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";
const ON = "border-exam-accent bg-exam-accent text-white";
const OFF = "cursor-not-allowed border-exam-line bg-exam-pane text-exam-ink-2";

/**
 * A listening document's recording, heard once: a play button, a pause button
 * (shown only while it plays, named for the recording, and handing focus to
 * the play button when it goes), a state ("1 écoute", "En cours", "En pause", "Écouté") and a progress bar
 * that only shows. It can be paused and resumed from the same point, never
 * sought, rewound or replayed. The listen is spent once playback really starts
 * (the `playing` event, unless a pause beat it there): a load error or a refused start before that offers a
 * retry, and after it only the end or an error ends the listen for good (the
 * audio element is then removed); any pause, a headset's or the system's too,
 * can be resumed. `hold` (the exam
 * timer is paused) pauses it and keeps it paused. `onProgress` gets the
 * position in seconds. `played` starts it spent, unless `resumeFrom` gives the
 * position to come back to, paused. An empty `src` (a clip the server no
 * longer has) says so and plays nothing; the questions stay answerable. A
 * button keeps focus when it turns off (aria-disabled).
 */
export function PlayOnceAudio({
  src,
  onStarted,
  onEnded,
  played = false,
  resumeFrom = null,
  onProgress,
  hold = false,
}) {
  const { t } = useTranslation();
  const url = resolveMediaUrl(src);
  const comesBack = played && typeof resumeFrom === "number";
  const [state, setState] = useState(comesBack ? "paused" : played ? "played" : "ready");
  const [share, setShare] = useState(played && !comesBack ? 1 : 0);
  const audioRef = useRef(null);
  // Playback really began: from here on the one listen is spent.
  const startedRef = useRef(played);
  const doneRef = useRef(played && !comesBack);
  // A position still to seek to (a recording that came back paused).
  const seekRef = useRef(comesBack ? resumeFrom : null);
  const playRef = useRef(null);
  // The pause button had focus when last heard of.
  const pauseFocusRef = useRef(false);

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  // The learner's pause, or the timer's.
  const halt = () => {
    const audio = audioRef.current;
    // At the very end there is nothing to pause: `ended` finishes the listen.
    if (!audio || audio.ended) return;
    audio.pause();
    // Before the sound really starts, the listen is not spent yet.
    setState(startedRef.current ? "paused" : "ready");
  };

  useEffect(() => {
    if (hold && state === "playing") halt();
  }, [hold, state]);

  const canPlay = Boolean(url) && !hold && ["ready", "failed", "paused"].includes(state);
  const canPause = state === "playing";

  // The pause button goes when the recording stops, by any means: its focus
  // goes to the play button rather than to the page.
  useLayoutEffect(() => {
    if (canPause || !pauseFocusRef.current) return;
    pauseFocusRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) playRef.current?.focus();
  }, [canPause]);

  const finish = (heardToTheEnd) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (heardToTheEnd) setShare(1);
    setState("played");
    onEnded?.();
  };

  const seek = (audio) => {
    if (seekRef.current === null) return;
    audio.currentTime = seekRef.current;
    seekRef.current = null;
  };

  const play = () => {
    const audio = audioRef.current;
    if (!canPlay || !audio) return;
    if (state === "failed") audio.load();
    seek(audio);
    // play() on an ended recording would start it over.
    if (audio.ended) {
      finish(true);
      return;
    }
    setState("playing");
    const started = audio.play();
    started?.catch?.(() => {
      // Refused: retry before the start, wait in pause after it. A pause of
      // ours also rejects here, and has already set the state.
      const refused = startedRef.current ? "paused" : "failed";
      setState((now) => (now === "playing" ? refused : now));
    });
  };

  // Also reached without our button (a media key).
  const onPlay = (event) => {
    if (hold) {
      halt();
      return;
    }
    seek(event.currentTarget);
    setState("playing");
  };

  const onPlaying = (event) => {
    if (startedRef.current) return;
    // A pause asked for before the start got there first: nothing was heard.
    if (event.currentTarget.paused) return;
    startedRef.current = true;
    onStarted?.();
  };

  const onError = () => {
    if (startedRef.current) finish(false);
    else setState("failed");
  };

  // Until a saved position is restored, the element's own one means nothing.
  const report = (audio) => {
    if (seekRef.current === null) onProgress?.(audio.currentTime);
  };

  // Ours or not (a headset, the system): a pause never spends the listen.
  const onPause = (event) => {
    if (doneRef.current) return;
    if (!startedRef.current) {
      setState((now) => (now === "playing" ? "ready" : now));
      return;
    }
    report(event.currentTarget);
    // The natural end pauses too: `ended` follows and finishes the listen.
    if (!event.currentTarget.ended) setState("paused");
  };

  const onTimeUpdate = (event) => {
    const { currentTime, duration } = event.currentTarget;
    report(event.currentTarget);
    if (seekRef.current !== null) return;
    if (Number.isFinite(duration) && duration > 0) setShare(Math.min(1, currentTime / duration));
  };

  const onLoadedMetadata = (event) => {
    const { duration } = event.currentTarget;
    if (seekRef.current === null || !(duration > 0)) return;
    if (seekRef.current >= duration) finish(true);
    else setShare(seekRef.current / duration);
  };

  const label = !url ? t("examMode.audio.unavailable") : t(`examMode.audio.${state}`);

  return (
    <div className="rounded-md border border-exam-line bg-exam-frame p-4">
      <p className="text-small text-exam-ink-2">{t("examMode.audio.hint")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          ref={playRef}
          type="button"
          onClick={play}
          aria-disabled={canPlay ? undefined : "true"}
          className={cx(BUTTON, canPlay ? ON : OFF)}
        >
          <PlayIcon mono size={20} />
          {t(state === "paused" ? "examMode.audio.resume" : "examMode.audio.play")}
        </button>
        {canPause && (
          <button
            type="button"
            onClick={() => {
              halt();
              playRef.current?.focus();
            }}
            onFocus={() => {
              pauseFocusRef.current = true;
            }}
            onBlur={(event) => {
              // Focus taken elsewhere; a removal leaves no target.
              if (event.relatedTarget) pauseFocusRef.current = false;
            }}
            aria-label={t("examMode.audio.pauseName")}
            className={cx(BUTTON, "border-exam-accent bg-exam-pane text-exam-ink")}
          >
            {t("examMode.audio.pause")}
          </button>
        )}
        <p aria-live="polite" className="min-w-0 flex-1 text-small font-medium text-exam-ink">
          {label}
        </p>
      </div>
      {url && (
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
      )}
      {/* No native controls: no seek. Gone once spent, so nothing can replay it. */}
      {url && state !== "played" && (
        <audio
          ref={audioRef}
          src={url}
          preload="auto"
          onPlay={onPlay}
          onPlaying={onPlaying}
          onEnded={() => finish(true)}
          onPause={onPause}
          onError={onError}
          onLoadedMetadata={onLoadedMetadata}
          onTimeUpdate={onTimeUpdate}
        />
      )}
    </div>
  );
}
