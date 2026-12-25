import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, CloseIcon, PlayIcon } from "../icons";
import { GLASS_FOCUS, cx } from "../ui";
import { QUIZ_LINE, QUIZ_TILE, QUIZ_TILE_STATE, QUIZ_TITLE } from "./quizStyles";
import { resolveMediaUrl } from "../../lib/media";

/**
 * Listen & Choose: plays audio, user picks the correct word from options.
 * Props: word (string to play), options=[string], correctAnswer (string), onAnswer(correct: bool, picked: string)
 */
export default function ListenChooseQuestion({ word, options, correctAnswer, onAnswer, disabled, generateTTS }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  // On at the start: the word is asked for as the question appears.
  const [playing, setPlaying] = useState(true);
  const [playCount, setPlayCount] = useState(0);
  const audioRef = useRef(null);
  // Gone (the next question, Leave): a sound that arrives later plays nothing.
  const aliveRef = useRef(true);

  // Through a new Promise, so a throw from generateTTS itself is caught too.
  const fetchAndPlay = () => new Promise((resolve) => resolve(generateTTS(word)))
    .then((res) => {
      if (!aliveRef.current) return;
      const url = resolveMediaUrl(res.data.audio_url);
      if (url) {
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => setPlaying(false);
        audio.onerror = () => setPlaying(false);
        audio.play().catch(() => setPlaying(false));
        setPlayCount((c) => c + 1);
      } else {
        setPlaying(false);
      }
    })
    .catch(() => {
      if (aliveRef.current) setPlaying(false);
    });

  const replay = () => {
    if (playing) return;
    setPlaying(true);
    fetchAndPlay();
  };

  // Auto-play on mount; the sound stops when the question goes.
  useEffect(() => {
    aliveRef.current = true;
    fetchAndPlay();
    return () => {
      aliveRef.current = false;
      audioRef.current?.pause();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelect = (option) => {
    if (disabled || selected != null) return;
    setSelected(option);
    onAnswer(option === correctAnswer, option);
  };

  return (
    <div>
      <h2 className={QUIZ_TITLE}>{t("practice.quiz.listenChoose.title")}</h2>
      <p className={QUIZ_LINE}>{t("practice.quiz.listenChoose.line")}</p>

      {/* Play button */}
      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={replay}
          disabled={playing}
          aria-label={t("practice.quiz.listenChoose.play")}
          className={cx(
            "glass-control flex size-16 cursor-pointer items-center justify-center text-accent",
            "transition-colors duration-150 ease-out motion-reduce:transition-none",
            "enabled:hover:bg-(--control-hover) disabled:cursor-default",
            playing && "bg-(--item-chosen)!",
            GLASS_FOCUS,
          )}
        >
          <PlayIcon mono size={28} />
        </button>
      </div>

      {/* Options grid */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:gap-3">
        {options.map((option, i) => {
          const isSelected = selected === option;
          const showResult = selected != null;
          const isRight = showResult && option === correctAnswer;
          const isWrong = showResult && isSelected && option !== correctAnswer;
          const state = !showResult
            ? QUIZ_TILE_STATE.open
            : isRight
              ? QUIZ_TILE_STATE.right
              : isWrong
                ? QUIZ_TILE_STATE.wrong
                : QUIZ_TILE_STATE.rest;

          return (
            <button
              key={i}
              onClick={() => handleSelect(option)}
              disabled={disabled || selected != null}
              className={cx(QUIZ_TILE, "justify-center gap-1.5 text-center", state)}
            >
              {isRight && <CheckIcon mono size={16} className="shrink-0" />}
              {isWrong && <CloseIcon mono size={16} className="shrink-0" />}
              <span className="min-w-0 break-words">{option}</span>
            </button>
          );
        })}
      </div>

      <p className="m-0 mt-4 text-small text-fg-2">
        {playCount === 0
          ? t("practice.quiz.listenChoose.autoplay")
          : t("practice.quiz.listenChoose.played", { count: playCount })}
      </p>
    </div>
  );
}
