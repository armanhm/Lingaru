import { useState, useEffect, useRef, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { startDictation, checkDictation } from "../../../api/media";
import { PlayIcon } from "../../icons";
import InlineRoundWidget from "../InlineRoundWidget";
import { resolveMediaUrl } from "../../../lib/media";
import { serverText } from "../../../lib/serverText";

/**
 * Inline dictation: one phrase, play audio, type response, grade.
 * Same backend endpoints as the full /practice/dictation page.
 */
export default function DictationInline() {
  const { t } = useTranslation();
  const [clip, setClip] = useState(null);
  const [userText, setUserText] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);   // { key, detail }: our own line, and the server's words if any
  const audioRef = useRef(null);

  const fetchRound = useCallback(() => startDictation()
    .then(({ data }) => {
      const next = {
        audio_clip_id: data.audio_clip.id,
        audio_url: data.audio_clip.audio_url,
      };
      setClip(next);
      // Auto-play first listen
      const url = resolveMediaUrl(next.audio_url);
      if (url) {
        const a = new Audio(url);
        audioRef.current = a;
        a.play().catch(() => {});
      }
    })
    .catch((err) => {
      setError({ key: "practice.dictation.startError", detail: err.response?.data?.detail });
      setClip(null);
    })
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchRound(); }, [fetchRound]);

  const nextRound = () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setUserText("");
    fetchRound();
  };

  const replay = () => {
    if (!clip) return;
    const url = resolveMediaUrl(clip.audio_url);
    if (url) {
      const a = new Audio(url);
      audioRef.current = a;
      a.play().catch(() => {});
    }
  };

  const submit = async () => {
    if (!clip || !userText.trim() || submitting) return;
    setSubmitting(true);
    try {
      const { data } = await checkDictation(clip.audio_clip_id, userText.trim());
      setResult(data);
    } catch (err) {
      setError({ key: "practice.dictation.checkError", detail: err.response?.data?.detail });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <InlineRoundWidget
      title={t("chat.rounds.dictation.title")}
      loading={loading}
      empty={!clip && !loading}
      emptyMessage={error ? serverText(error.detail) || t(error.key) : t("chat.rounds.dictation.empty")}
      emptyHint={error ? undefined : t("chat.rounds.dictation.emptyHint")}
      emptyCtaTo={error ? undefined : "/practice/dictation"}
      emptyCtaLabel={error ? undefined : t("chat.rounds.dictation.open")}
      score={result ? { correct: result.correct ? 1 : 0, total: 1 } : null}
      onAgain={result ? nextRound : null}
      fullSessionTo="/practice/dictation"
    >
      {clip && !result && (
        <div className="space-y-3">
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={replay}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl mode-grad-bg text-white text-[13px] font-bold shadow-xs active:scale-95 transition-all focus-ring"
            >
              <PlayIcon size={14} />
              {t("practice.dictation.replay")}
            </button>
          </div>
          <textarea
            value={userText}
            onChange={(e) => setUserText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder={t("practice.dictation.placeholder")}
            aria-label={t("practice.dictation.typeLabel")}
            className="w-full rounded-xl border-2 border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-[14px] focus:border-(--mode-accent) focus:ring-2 focus:ring-(--mode-accent)/30 outline-hidden resize-none"
          />
          <div className="flex justify-center">
            <button
              type="button"
              onClick={submit}
              disabled={!userText.trim() || submitting}
              className="px-4 py-1.5 rounded-lg text-[12px] font-bold mode-grad-bg text-white shadow-xs active:scale-95 transition-all disabled:opacity-40 focus-ring"
            >
              {submitting ? t("practice.dictation.checking") : t("practice.dictation.check")}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400">{t("chat.rounds.dictation.expected")}</span>
            <span className="text-[14px] font-semibold text-success-700 dark:text-success-300">
              {result.expected}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400">{t("chat.quiz.you")}</span>
            <span className={`text-[14px] font-semibold ${result.correct ? "text-surface-900 dark:text-surface-100" : "text-danger-700 dark:text-danger-300"}`}>
              {result.user_text}
            </span>
          </div>
          {typeof result.accuracy === "number" && (
            <p className="text-[12px] text-surface-500 dark:text-surface-400">
              <Trans
                i18nKey="chat.rounds.dictation.score"
                values={{ percent: Math.round(result.accuracy * 100) }}
                components={{ b: <span className="font-bold" /> }}
              />
            </p>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
