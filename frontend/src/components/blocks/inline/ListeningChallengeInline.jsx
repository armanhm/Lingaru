import { useState, useEffect, useRef, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomVocabulary, normalizeVocabResponse } from "../../../api/content";
import { generateTTS } from "../../../api/media";
import InlineRoundWidget from "../InlineRoundWidget";
import { resolveMediaUrl } from "../../../lib/media";
import { heardRight } from "../../../lib/games";

/**
 * Inline Listening Challenge: hear a French word, type what you heard.
 * Single round, no streak / lives. Audio is TTS-generated on demand,
 * same as the full page.
 */
export default function ListeningChallengeInline() {
  const { t } = useTranslation();
  const [word, setWord] = useState(null);
  const [input, setInput] = useState("");
  const [result, setResult] = useState(null);    // null | 'correct' | 'wrong'
  const [loading, setLoading] = useState(true);
  const [audioUrl, setAudioUrl] = useState(null);
  const audioRef = useRef(null);
  const inputRef = useRef(null);

  const fetchRound = useCallback(() => getRandomVocabulary(1, { singleWord: true })
    .then(async ({ data }) => {
      const vocab = normalizeVocabResponse(data)[0];
      if (!vocab?.french) {
        setWord(null);
        return;
      }
      setWord(vocab);
      // Generate audio (fire-and-forget; user can replay if it fails)
      try {
        const tts = await generateTTS(vocab.french, "fr");
        setAudioUrl(resolveMediaUrl(tts.data.audio_url));
      } catch {
        /* TTS may fail in offline / no-key environments; user sees no replay */
      }
    })
    .catch(() => setWord(null))
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchRound(); }, [fetchRound]);

  const nextRound = () => {
    setLoading(true);
    setResult(null);
    setInput("");
    setAudioUrl(null);
    fetchRound();
  };

  // Auto-play once when the audio is first available
  useEffect(() => {
    if (audioUrl && !result) {
      const a = new Audio(audioUrl);
      audioRef.current = a;
      a.play().catch(() => {});
      // Focus input after audio
      setTimeout(() => inputRef.current?.focus(), 300);
    }
  }, [audioUrl, result]);

  const replay = () => {
    if (!audioUrl) return;
    const a = new Audio(audioUrl);
    audioRef.current = a;
    a.play().catch(() => {});
  };

  const submit = () => {
    if (!input.trim() || result || !word) return;
    setResult(heardRight(input, word) ? "correct" : "wrong");
  };

  return (
    <InlineRoundWidget
      title={t("miniGames.names.listening")}
      loading={loading}
      empty={!word && !loading}
      emptyMessage={t("chat.rounds.listening.empty")}
      emptyHint={t("chat.rounds.listening.emptyHint")}
      emptyCtaTo="/topics"
      emptyCtaLabel={t("chat.rounds.seeTopics")}
      score={result ? { correct: result === "correct" ? 1 : 0, total: 1 } : null}
      onAgain={result ? nextRound : null}
      fullSessionTo="/mini-games/listening-challenge"
    >
      {word && (
        <div className="space-y-3">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={replay}
              disabled={!audioUrl}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl mode-grad-bg text-white text-[13px] font-bold shadow-xs active:scale-95 transition-all focus-ring disabled:opacity-40"
            >
              {t("practice.dictation.replay")}
            </button>
          </div>
          {!result ? (
            <>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder={t("chat.rounds.listening.placeholder")}
                aria-label={t("chat.rounds.listening.label")}
                className="w-full rounded-xl border-2 border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 px-3 py-2 text-[14px] text-center focus:border-(--mode-accent) focus:ring-2 focus:ring-(--mode-accent)/30 outline-hidden"
              />
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={submit}
                  disabled={!input.trim()}
                  className="px-4 py-1.5 rounded-lg text-[12px] font-bold mode-grad-bg text-white shadow-xs active:scale-95 transition-all disabled:opacity-40 focus-ring"
                >
                  {t("miniGames.listening.check")}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-1.5 text-center">
              <p className={`text-[14px] font-bold ${result === "correct" ? "text-success-700 dark:text-success-300" : "text-danger-700 dark:text-danger-300"}`}>
                {t(result === "correct" ? "chat.rounds.listening.right" : "chat.rounds.listening.wrong")}
              </p>
              <p className="text-[12px] text-surface-500 dark:text-surface-400">
                <Trans
                  i18nKey={word.english ? "chat.rounds.listening.wordWasMeaning" : "chat.rounds.listening.wordWas"}
                  values={{ word: word.french, english: word.english }}
                  components={{
                    fr: <span lang="fr" className="font-bold text-surface-900 dark:text-surface-50" />,
                    en: <span lang="en" className="italic" />,
                  }}
                />
              </p>
            </div>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
