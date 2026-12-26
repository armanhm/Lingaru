import { useState, useEffect, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { getRandomVocabulary, normalizeVocabResponse } from "../../../api/content";
import InlineRoundWidget from "../InlineRoundWidget";
import { shuffle } from "../../../lib/text";
import { sameWord } from "../../../lib/games";

/**
 * One round of Word Scramble inline. Mirrors the simplest form of the
 * full-page version (`pages/WordScramble.jsx`): single word, shuffled
 * letter tiles, click to fill the answer slots, success when the answer
 * matches the target (accent-insensitive).
 *
 * No timer, no streak, those belong to the full session. We're just
 * giving the user a taste in the chat so they can decide whether to
 * jump into the focused page.
 */

export default function WordScrambleInline() {
  const { t } = useTranslation();
  const [word, setWord] = useState(null);          // { french, english, ... } from /content/vocabulary/random/
  const [tiles, setTiles] = useState([]);          // [{ letter, used }]
  const [slots, setSlots] = useState([]);          // tile indices in placement order
  const [phase, setPhase] = useState("loading");   // loading | playing | correct | wrong
  const [loading, setLoading] = useState(true);

  const fetchRound = useCallback(() => getRandomVocabulary(1, { singleWord: true })
    .then(({ data }) => {
      const vocab = normalizeVocabResponse(data)[0] || null;
      if (!vocab || !vocab.french) {
        setWord(null);
      } else {
        setWord(vocab);
        const letters = vocab.french.replace(/\s+/g, "").split("");
        setTiles(shuffle(letters).map((letter) => ({ letter, used: false })));
        setPhase("playing");
      }
    })
    .catch(() => setWord(null))
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchRound(); }, [fetchRound]);

  const nextRound = () => {
    setLoading(true);
    setPhase("loading");
    setSlots([]);
    fetchRound();
  };

  const placeTile = (i) => {
    if (phase !== "playing" || tiles[i].used) return;
    const next = [...tiles];
    next[i] = { ...next[i], used: true };
    setTiles(next);
    const placed = [...slots, i];
    setSlots(placed);
    // The last tile checks the answer.
    const target = word.french.replace(/\s+/g, "");
    if (placed.length !== target.length) return;
    const guess = placed.map((k) => next[k].letter).join("");
    setPhase(sameWord(guess, target) ? "correct" : "wrong");
  };

  const removeSlot = (j) => {
    if (phase !== "playing") return;
    const tileIdx = slots[j];
    const next = [...tiles];
    next[tileIdx] = { ...next[tileIdx], used: false };
    setTiles(next);
    setSlots(slots.filter((_, k) => k !== j));
  };

  const wordLen = word ? word.french.replace(/\s+/g, "").length : 0;

  return (
    <InlineRoundWidget
      title={t("miniGames.names.wordScramble")}
      loading={loading}
      empty={!word && !loading}
      emptyMessage={t("chat.rounds.scramble.empty")}
      emptyHint={t("chat.rounds.scramble.emptyHint")}
      emptyCtaTo="/topics"
      emptyCtaLabel={t("chat.rounds.seeTopics")}
      score={phase === "correct" || phase === "wrong" ? { correct: phase === "correct" ? 1 : 0, total: 1 } : null}
      onAgain={phase === "correct" || phase === "wrong" ? nextRound : null}
      fullSessionTo="/mini-games/word-scramble"
    >
      {word && (
        <div className="space-y-3">
          <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400 text-center">
            {t("miniGames.wordScramble.prompt")}
          </p>
          <p lang="en" className="text-[18px] font-bold text-center text-surface-900 dark:text-surface-50">
            {word.english}
          </p>

          {/* Answer slots */}
          <div className="flex flex-wrap justify-center gap-1.5">
            {Array.from({ length: wordLen }).map((_, j) => {
              const tileIdx = slots[j];
              const letter = tileIdx != null ? tiles[tileIdx].letter : "";
              const filled = !!letter;
              const colorClass =
                phase === "correct" && filled
                  ? "border-success-500 bg-success-50 dark:bg-success-900/30"
                  : phase === "wrong" && filled
                  ? "border-danger-500 bg-danger-50 dark:bg-danger-900/30"
                  : filled
                  ? "border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-800"
                  : "border-dashed border-surface-300 dark:border-surface-600 bg-transparent";
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => removeSlot(j)}
                  aria-label={filled ? undefined : t("miniGames.wordScramble.empty", { place: j + 1, total: wordLen })}
                  disabled={!filled || phase !== "playing"}
                  className={`w-8 h-9 rounded-lg border-2 text-base font-bold flex items-center justify-center transition-all ${colorClass}`}
                >
                  {letter ? letter.toUpperCase() : ""}
                </button>
              );
            })}
          </div>

          {/* Letter tiles */}
          <div className="flex flex-wrap justify-center gap-1.5">
            {tiles.map((t, i) => (
              <button
                key={i}
                type="button"
                onClick={() => placeTile(i)}
                disabled={t.used || phase !== "playing"}
                className={`w-8 h-9 rounded-lg text-base font-bold flex items-center justify-center transition-all ${
                  t.used
                    ? "bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400"
                    : "bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-50 border-2 border-surface-200 dark:border-surface-600 hover:border-(--mode-accent) active:scale-95"
                }`}
              >
                {t.letter.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Result message */}
          {phase === "correct" && (
            <p className="text-[12px] text-center font-semibold text-success-700 dark:text-success-300">
              <Trans i18nKey="chat.rounds.wellDone" values={{ word: word.french }} components={{ fr: <span lang="fr" className="font-bold" /> }} />
            </p>
          )}
          {phase === "wrong" && (
            <p className="text-[12px] text-center font-semibold text-danger-700 dark:text-danger-300">
              <Trans i18nKey="chat.rounds.answerWas" values={{ word: word.french }} components={{ fr: <span lang="fr" className="font-bold" /> }} />
            </p>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
