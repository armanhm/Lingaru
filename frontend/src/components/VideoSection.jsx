import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { submitLessonVideo } from "../api/content";
import { useToast } from "../contexts/ToastContext";
import AudioPlayButton from "./AudioPlayButton";
import { ErrorIcon, InfoIcon, SpinnerIcon, VideoIcon, WarningIcon } from "./icons";
import { Button, Example, MarginNote, SHEET_FOCUS, SheetGap, SheetHeading, cx } from "./ui";
import { serverText } from "../lib/serverText";

/*
 * The video part of a lesson, set on the sheet: the player, then the
 * transcript, the words and the expressions as plain stacked entries.
 */

function formatTime(seconds) {
  if (!seconds) return "";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function YouTubeEmbed({ videoId, title }) {
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center rounded-sm bg-canvas">
          <SpinnerIcon size={32} className="text-fg-2 motion-safe:animate-spin" />
        </div>
      )}
      <iframe
        className="absolute inset-0 h-full w-full rounded-sm"
        src={`https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1`}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

function TranscriptPanel({ transcriptFr, transcriptEn, learnsEnglish }) {
  const { t } = useTranslation();
  // Open on the language being learned; fall back to the one that exists.
  const wanted = learnsEnglish ? "en" : "fr";
  const [picked, setPicked] = useState(null);
  const lang = picked || (wanted === "en" ? (transcriptEn ? "en" : "fr") : transcriptFr ? "fr" : "en");
  const setLang = setPicked;
  const text = lang === "fr" ? transcriptFr : transcriptEn;

  if (!transcriptFr && !transcriptEn) return null;

  const tab = (code, label) => (
    <button
      type="button"
      onClick={() => setLang(code)}
      aria-pressed={lang === code}
      className={cx(
        "min-h-11 px-3 text-small hover:text-accent-strong",
        lang === code ? "text-accent-strong underline underline-offset-4" : "text-fg-2",
        SHEET_FOCUS,
      )}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="flex items-center justify-between">
        <h3 className="m-0 text-body font-semibold text-fg">{t("lesson.video.transcript")}</h3>
        <div className="flex">
          {transcriptFr && tab("fr", t("lesson.video.french"))}
          {transcriptEn && tab("en", t("lesson.video.english"))}
        </div>
      </div>
      <div
        lang={lang}
        className="max-h-48 overflow-y-auto whitespace-pre-line border-l-2 border-line-strong pl-4 pr-1 text-small leading-relaxed text-fg"
      >
        {text}
      </div>
    </div>
  );
}

function VideoVocabularyEntry({ word, learnsEnglish }) {
  const { t } = useTranslation();
  const lang = learnsEnglish ? "en" : "fr";
  const headword = learnsEnglish ? word.english : word.french;
  const translation = learnsEnglish ? word.french : word.english;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        {word.timestamp_seconds > 0 && (
          <MarginNote
            full={formatTime(word.timestamp_seconds)}
            srText={t("lesson.video.minute", { time: formatTime(word.timestamp_seconds) })}
          />
        )}
        <AudioPlayButton text={headword} lang={lang} />
      </div>
      {word.pronunciation && !learnsEnglish && <p className="m-0 text-small text-fg-2">{word.pronunciation}</p>}
      <p lang={learnsEnglish ? "fr" : "en"} className="m-0 text-body text-fg-2">{translation}</p>
      {word.example_sentence && (
        <div className="mt-2 flex items-start gap-1">
          <Example text={word.example_sentence} lang={lang} />
          <AudioPlayButton text={word.example_sentence} lang={lang} />
        </div>
      )}
    </li>
  );
}

function VideoExpressionEntry({ expr, learnsEnglish }) {
  const lang = learnsEnglish ? "en" : "fr";
  const phrase = learnsEnglish ? expr.expression_en : expr.expression_fr;
  const translation = learnsEnglish ? expr.expression_fr : expr.expression_en;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex items-baseline gap-1">
        <span lang={lang} className="text-body text-fg [overflow-wrap:anywhere]">{phrase}</span>
        <AudioPlayButton text={phrase} lang={lang} />
      </div>
      <p lang={learnsEnglish ? "fr" : "en"} className="m-0 text-body text-fg-2">{translation}</p>
      {expr.context_sentence && (
        <div className="mt-2">
          <Example text={expr.context_sentence} lang={lang} />
        </div>
      )}
    </li>
  );
}

// Reason codes the video task stores in error_message (#97).
const ERROR_CODES = [
  "no_captions",
  "captions_disabled",
  "video_unavailable",
  "bad_url",
  "bad_reply",
  "internal_error",
  "fetch_failed",
  "ai_unavailable",
];

const STATUS_ICON = { pending: InfoIcon, processing: SpinnerIcon, failed: ErrorIcon };

function StatusBanner({ status, errorMessage }) {
  const { t } = useTranslation();
  if (status === "ready") return null;

  const key = STATUS_ICON[status] ? status : "pending";
  const Icon = STATUS_ICON[key];
  // A stored code gets translated text; older rows hold free text, shown as is.
  const isCode = ERROR_CODES.includes(errorMessage);
  const message =
    key === "failed"
      ? isCode
        ? t(`lesson.video.errors.${errorMessage}`)
        : errorMessage || t("lesson.video.failed")
      : t(`lesson.video.${key}`);
  const lower = (errorMessage || "").toLowerCase();
  const isYouTubeBlock =
    errorMessage === "fetch_failed" ||
    ["datacenter", "ip block", "requestblocked", "ipblocked", "rate limit"].some((w) => lower.includes(w));

  return (
    <div role={key === "failed" ? "alert" : "status"} className="border-l-2 border-line-strong pl-4">
      <p className={cx("m-0 flex items-start gap-2 text-body", key === "failed" ? "text-err" : "text-fg")}>
        <Icon size={20} className={cx("mt-0.5 shrink-0", key === "processing" && "motion-safe:animate-spin")} />
        <span>{message}</span>
      </p>
      {key !== "failed" && <p className="m-0 mt-1 text-small text-fg-2">{t("lesson.video.refresh")}</p>}
      {key === "failed" && isYouTubeBlock && (
        <div className="mt-2 text-small leading-relaxed text-fg-2">
          <p className="m-0 mb-1 flex items-center gap-1.5 font-semibold text-fg">
            <WarningIcon size={16} className="shrink-0" />
            {t("lesson.video.why")}
          </p>
          <p className="m-0">{t("lesson.video.whyText")}</p>
          <p className="m-0 mt-1.5 font-semibold text-fg">{t("lesson.video.workarounds")}</p>
          <ol className="m-0 mt-1 list-decimal pl-5">
            <li>{t("lesson.video.workaround1")}</li>
            <li>{t("lesson.video.workaround2")}</li>
          </ol>
        </div>
      )}
    </div>
  );
}

function VideoUrlForm({ lessonId, onSubmitted }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const { showToast } = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    try {
      const res = await submitLessonVideo(lessonId, url.trim());
      showToast(t("lesson.video.submitted"), "success");
      onSubmitted(res.data);
    } catch (err) {
      const status = err.response?.status;
      let msg = serverText(err.response?.data?.detail) || t("lesson.video.submitFailed");
      if (status === 401) msg = t("lesson.video.expired");
      if (status === 403) msg = t("lesson.video.staffOnly");
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border-l-2 border-line-strong pl-4">
      <h3 className="m-0 flex items-center gap-2 text-body font-semibold text-fg">
        <VideoIcon size={20} className="shrink-0 text-fg-2" />
        {t("lesson.video.addTitle")}
      </h3>
      <p className="m-0 mb-3 mt-1 text-small text-fg-2">{t("lesson.video.addHint")}</p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          aria-label={t("lesson.video.urlLabel")}
          className="min-h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-3 text-body text-fg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet"
          disabled={loading}
        />
        <Button type="submit" disabled={loading || !url.trim()}>
          {loading ? t("lesson.video.submitting") : t("lesson.video.submit")}
        </Button>
      </form>
    </div>
  );
}

export default function VideoSection({ video, lessonId, isStaff, lessonQuestionCount, learnsEnglish = false }) {
  const { t } = useTranslation();
  const [currentVideo, setCurrentVideo] = useState(video);

  // No video and not staff, show nothing
  if (!currentVideo && !isStaff) return null;

  // No video but staff, show submission form
  if (!currentVideo && isStaff) {
    return (
      <section aria-labelledby="lesson-video">
        <SheetHeading>
          <span id="lesson-video">{t("lesson.video.heading")}</span>
        </SheetHeading>
        <VideoUrlForm lessonId={lessonId} onSubmitted={setCurrentVideo} />
        <SheetGap />
      </section>
    );
  }

  const { youtube_id, title, status, error_message, transcript_fr, transcript_en, vocabulary, expressions } = currentVideo;
  const isReady = status === "ready";
  const hasVocab = vocabulary?.length > 0;
  const hasExpressions = expressions?.length > 0;

  return (
    <section aria-labelledby="lesson-video">
      <SheetHeading>
        <span id="lesson-video">{t("lesson.video.heading")}</span>
      </SheetHeading>
      {isStaff && (
        <button
          type="button"
          onClick={() => setCurrentVideo(null)}
          className={cx("mb-3 min-h-11 text-small text-fg-2 underline hover:text-accent-strong", SHEET_FOCUS)}
        >
          {t("lesson.video.replace")}
        </button>
      )}

      <div className="flex flex-col gap-5">
        {youtube_id && <YouTubeEmbed videoId={youtube_id} title={t("lesson.video.title")} />}
        {title && <p className="m-0 text-body text-fg">{title}</p>}

        <StatusBanner status={status} errorMessage={error_message} />

        {isReady && (transcript_fr || transcript_en) && (
          <TranscriptPanel transcriptFr={transcript_fr} transcriptEn={transcript_en} learnsEnglish={learnsEnglish} />
        )}

        {isReady && hasVocab && (
          <div>
            <SheetHeading level={3} note={t("lesson.video.words", { count: vocabulary.length })}>
              {t("lesson.video.fromVideo")}
            </SheetHeading>
            <ul role="list" className="m-0 list-none p-0">
              {vocabulary.map((word) => (
                <VideoVocabularyEntry key={word.id} word={word} learnsEnglish={learnsEnglish} />
              ))}
            </ul>
          </div>
        )}

        {isReady && hasExpressions && (
          <div>
            <SheetHeading level={3} note={t("lesson.video.expressionCount", { count: expressions.length })}>
              {t("lesson.video.expressions")}
            </SheetHeading>
            <ul role="list" className="m-0 list-none p-0">
              {expressions.map((expr) => (
                <VideoExpressionEntry key={expr.id} expr={expr} learnsEnglish={learnsEnglish} />
              ))}
            </ul>
          </div>
        )}

        {isReady && lessonQuestionCount > 0 && (
          <div>
            <p className="m-0 text-body font-semibold text-fg">{t("lesson.video.practiceTitle")}</p>
            <p className="m-0 mb-3 text-small text-fg-2">
              {t("lesson.video.practiceCount", { count: lessonQuestionCount })}
            </p>
            <Button asChild>
              <Link to={`/practice/quiz/${lessonId}`}>{t("lesson.video.practiceNow")}</Link>
            </Button>
          </div>
        )}
      </div>
      <SheetGap />
    </section>
  );
}
