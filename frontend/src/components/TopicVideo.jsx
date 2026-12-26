import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { resolveMediaUrl } from "../lib/media";
import { frenchSpaces } from "../lib/text";
import { ChevronDownIcon } from "./icons";
import { READING_FOCUS } from "./patterns/reading";
import { cx } from "./ui";

/*
 * Our own lesson video on a grammar topic (/grammar/topics/:slug), between
 * the summary and the explanation: the cover with a play button and the
 * length, and under it what is said, closed at first.
 *
 * Before play only the cover loads (`preload="none"`), in the room the video
 * will need. The whole cover is the button. Play starts inside the click, as
 * Safari asks, with the browser's own controls, and takes the focus along, so
 * the keyboard goes on from there. When the file cannot be played, a line
 * says so and what is said opens; the page goes on without the video.
 */

const ROUNDED = "rounded-[18px]";

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function TopicVideo({ video, title }) {
  const { t } = useTranslation();
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const player = useRef(null);
  const transcriptId = useId();

  const start = () => {
    // The controls must be there before the video can take the focus.
    flushSync(() => setStarted(true));
    player.current.focus();
    // Refused by the browser: its controls are there. A broken file: onError.
    player.current.play().catch(() => {});
  };

  const fail = () => {
    setFailed(true);
    setOpen(true);
  };

  const length = clock(video.seconds);

  return (
    <section aria-label={t("grammar.topic.video.label")} className="mb-9">
      <div
        className={cx("relative bg-canvas", ROUNDED)}
        style={{ aspectRatio: `${video.width} / ${video.height}` }}
      >
        <video
          ref={player}
          src={resolveMediaUrl(video.url)}
          poster={resolveMediaUrl(video.cover_url)}
          preload="none"
          playsInline
          controls={started && !failed}
          tabIndex={started && !failed ? 0 : -1}
          lang="fr"
          aria-label={title}
          aria-hidden={!started}
          onError={fail}
          className={cx("block h-full w-full [&:fullscreen]:rounded-none", ROUNDED, READING_FOCUS)}
        />
        {!started && (
          <button
            type="button"
            onClick={start}
            aria-label={t("grammar.topic.video.play", { title, length })}
            className={cx("group absolute inset-0 cursor-pointer", ROUNDED, READING_FOCUS)}
          >
            <span
              className={cx(
                "absolute bottom-2.5 left-2.5 grid size-11 place-items-center rounded-full bg-accent text-on-accent shadow-lg",
                "transition-colors duration-150 ease-out motion-reduce:transition-none group-hover:bg-accent-strong",
              )}
            >
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" className="ml-[3px]">
                <path d="M6 3.5v17a1 1 0 0 0 1.5.86l14-8.5a1 1 0 0 0 0-1.72l-14-8.5A1 1 0 0 0 6 3.5z" fill="currentColor" />
              </svg>
            </span>
            {/* On the picture, which is the same in every theme: so is this. */}
            <span className="absolute bottom-3 right-3 rounded-[8px] bg-[rgba(10,16,36,0.78)] px-2.5 py-1 text-small leading-normal text-white tabular-nums">
              {length}
            </span>
          </button>
        )}
      </div>

      <p role="status" className="m-0 text-body text-fg-2 not-empty:mt-3">
        {failed && t("grammar.topic.video.failed")}
      </p>

      <button
        type="button"
        aria-expanded={open}
        aria-controls={transcriptId}
        onClick={() => setOpen(!open)}
        className={cx(
          "mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-full pr-3 font-semibold text-fg hover:text-accent-strong",
          READING_FOCUS,
        )}
      >
        <ChevronDownIcon mono size={16} className={cx("shrink-0", !open && "-rotate-90")} />
        {t("grammar.topic.video.transcript")}
      </button>
      <div id={transcriptId} hidden={!open} lang="fr" className="pl-6 text-body leading-[1.6] text-fg">
        {video.transcript.map((line, i) => (
          <p key={i} className="m-0 mt-2 first:mt-0">{frenchSpaces(line, "fr")}</p>
        ))}
      </div>
    </section>
  );
}
