import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { startDictation, checkDictation } from "../api/media";
import { useCountUp } from "../hooks/useAnimations";
import { useAuth } from "../contexts/AuthContext";
import { Field, Input, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { DictationIcon, PlayIcon } from "../components/icons";
import {
  ExerciseBar,
  ExerciseCard,
  ExerciseFeedback,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";
import { resolveMediaUrl } from "../lib/media";
import { serverText } from "../lib/serverText";

/*
 * Dictation (/practice/dictation), on the Exercise pattern: the learner asks
 * for a sentence, hears it (and may hear it again), types it and has it
 * checked. There is no fixed length: Next sentence goes on as long as they
 * like, and the XP of the session shows in the card. Leaving stops the clip.
 * French only for now: a learner of English is sent to the assistant.
 */

const BACK_TO = "/practice";
function DictationPage({ children }) {
  const { t } = useTranslation();
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("practice.dictation.title")} backTo={BACK_TO} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

export default function Dictation() {
  const { user } = useAuth();
  return user?.target_language === "en" ? <ComingSoon /> : <Listen />;
}

function ComingSoon() {
  const { t } = useTranslation();
  const lineId = useId();
  return (
    <DictationPage>
      <ExerciseCard labelledBy={lineId}>
        <PageState
          kind="empty"
          on="panel"
          id={lineId}
          message={t("common.comingSoonForEnglish")}
          action={
            <>
              <p className="m-0 text-body text-fg-2">{t("common.askAssistantInstead")}</p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link to="/assistant" className={EXERCISE_ACTION.primary}>
                  {t("practice.dictation.openAssistant")}
                </Link>
                <Link to={BACK_TO} className={EXERCISE_ACTION.secondary}>
                  {t("common.backToPractice")}
                </Link>
              </div>
            </>
          }
        />
      </ExerciseCard>
    </DictationPage>
  );
}

function Listen() {
  const { t } = useTranslation();
  const titleId = useId();
  // idle (before the first sentence) | starting | listening | answered
  const [phase, setPhase] = useState("idle");
  const [startError, setStartError] = useState(null);  // the server's detail, or "" for our own line
  const [clip, setClip] = useState(null);
  const [text, setText] = useState("");
  const [checkError, setCheckError] = useState(null);  // as startError, for a failed check
  const [gone, setGone] = useState(false);  // this sentence cannot be checked any more
  const [checking, setChecking] = useState(false);      // a sentence is on its way to be checked
  const [result, setResult] = useState(null);
  const [totalXP, setTotalXP] = useState(0);
  const animatedXP = useCountUp(totalXP, 500);

  // The clip playing now, so a new one, a replay or leaving can stop it.
  const audioRef = useRef(null);
  // False once the page is gone: a clip or a result that comes back after
  // the learner left is dropped (no sound on another page).
  const aliveRef = useRef(true);
  // One sentence at a time: a second Check before the first comes back is
  // ignored, so a double press sends one sentence.
  const submittingRef = useRef(false);

  // Asks the card to take focus after the next render: after an answer or a
  // failed start, each of which removes the control that had focus. A new
  // sentence's field takes focus itself (autoFocus) instead.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  const play = useCallback((rawUrl) => {
    const url = resolveMediaUrl(rawUrl);
    if (!url) return;
    audioRef.current?.pause();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.play().catch(() => {});
  }, []);

  // Start, Retry and Next sentence: ask for a clip and play it once.
  const start = useCallback(async () => {
    audioRef.current?.pause();
    setPhase("starting");
    setStartError(null);
    setResult(null);
    setCheckError(null);
    setGone(false);
    setText("");
    try {
      const res = await startDictation();
      if (!aliveRef.current) return;
      const next = { id: res.data.audio_clip.id, url: res.data.audio_clip.audio_url };
      setClip(next);
      setPhase("listening");
      play(next.url);
    } catch (err) {
      if (!aliveRef.current) return;
      setStartError(err.response?.data?.detail || "");
      setPhase("idle");
      focusCard();
    }
  }, [play, focusCard]);

  const handleCheck = useCallback(
    async (e) => {
      e.preventDefault();
      const given = text.trim();
      if (!clip || !given || submittingRef.current) return;
      submittingRef.current = true;
      setChecking(true);
      try {
        const res = await checkDictation(clip.id, given);
        if (!aliveRef.current) return;
        setCheckError(null);
        setResult(res.data);
        setPhase("answered");
        if (res.data.xp_earned) setTotalXP((xp) => xp + res.data.xp_earned);
        focusCard();
      } catch (err) {
        // The sentence stays in its field to check again.
        if (!aliveRef.current) return;
        const isGone = err.response?.status === 404;
        setGone(isGone);
        setCheckError((!isGone && err.response?.data?.detail) || "");
      } finally {
        submittingRef.current = false;
        if (aliveRef.current) setChecking(false);
      }
    },
    [clip, text, focusCard],
  );

  // While the result shows, Enter or Space goes on (Escape is the bar's).
  const keys = useMemo(() => {
    if (phase !== "answered") return {};
    const next = (e) => {
      e.preventDefault();
      start();
    };
    return { Enter: next, " ": next };
  }, [phase, start]);
  useExerciseKeys({ bindings: keys });

  if (startError !== null) {
    return (
      <DictationPage>
        <ExerciseCard labelledBy={titleId}>
          <PageState
            kind="error"
            on="panel"
            id={titleId}
            message={serverText(startError) || t("practice.dictation.startError")}
            onRetry={start}
          />
        </ExerciseCard>
      </DictationPage>
    );
  }

  if (phase === "starting") {
    return (
      <DictationPage>
        <ExerciseCard labelledBy={titleId}>
          <PageState kind="loading" on="panel" id={titleId} />
        </ExerciseCard>
      </DictationPage>
    );
  }

  if (phase === "idle") {
    return (
      <DictationPage>
        <ExerciseCard labelledBy={titleId}>
          <DictationIcon mono size={40} className="mx-auto block text-accent" />
          <h2 id={titleId} className="m-0 mt-4 text-h2 text-fg">
            {t("practice.dictation.readyTitle")}
          </h2>
          <p className="m-0 mx-auto mt-2 max-w-sm text-body text-fg-2">{t("practice.dictation.readyLine")}</p>
          <div className="mt-8">
            <button type="button" onClick={start} className={EXERCISE_ACTION.primary}>
              {t("practice.dictation.start")}
            </button>
          </div>
        </ExerciseCard>
      </DictationPage>
    );
  }

  // Listening, then the result: the same card, the clip can be heard again.
  return (
    <DictationPage>
      <ExerciseCard labelledBy={titleId}>
        <h2 id={titleId} className="m-0 text-h3 text-fg">
          {t("practice.dictation.listenTitle")}
        </h2>
        <div className="mt-4">
          <button type="button" onClick={() => play(clip?.url)} className={cx(EXERCISE_ACTION.secondary, "gap-2")}>
            <PlayIcon mono size={20} />
            {t("practice.dictation.replay")}
          </button>
        </div>

        {phase === "listening" ? (
          <form onSubmit={handleCheck} className="mx-auto mt-8 max-w-sm">
            {checkError !== null && (
              <p role="alert" className="m-0 mb-3 text-small text-err">
                {serverText(checkError) || t(gone ? "practice.dictation.gone" : "practice.dictation.checkError")}
              </p>
            )}
            <div className="text-left">
              <Field label={t("practice.dictation.typeLabel")}>
                <Input
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setCheckError(null);
                  }}
                  placeholder={t("practice.dictation.placeholder")}
                  lang="fr"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Field>
            </div>
            {/* While it checks, Check stays focusable (aria-disabled, and
                handleCheck sends one sentence at a time), so a failed check
                leaves focus on it; an empty field cannot be checked. */}
            <button
              type="submit"
              disabled={!text.trim()}
              aria-disabled={checking || undefined}
              className={cx(
                EXERCISE_ACTION.primary,
                "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
              )}
            >
              {t("practice.dictation.check")}
            </button>
            {checking && (
              <p role="status" className="m-0 mt-3 text-small text-fg-2">
                {t("practice.dictation.checking")}
              </p>
            )}
            {gone && (
              <button type="button" onClick={start} className={cx(EXERCISE_ACTION.secondary, "mt-3 w-full")}>
                {t("practice.dictation.next")}
              </button>
            )}
          </form>
        ) : (
          <>
            <ExerciseFeedback
              key={clip?.id}
              correct={result.correct}
              given={result.user_text}
              expected={result.expected ?? result.expected_text}
              lang="fr"
            />
            {result.accuracy != null && (
              <p className="m-0 mt-3 text-small text-fg-2">
                {t("practice.dictation.accuracy")}{" "}
                <span className="font-semibold tabular-nums text-fg">{Math.round(result.accuracy * 100)}%</span>
              </p>
            )}
            <div className="mt-6">
              <button type="button" onClick={start} className={EXERCISE_ACTION.primary}>
                {t("practice.dictation.next")}
              </button>
            </div>
          </>
        )}

        {totalXP > 0 && (
          <p className="m-0 mt-6 text-small tabular-nums text-fg-2">
            {t("practice.dictation.xpSession", { xp: animatedXP })}
          </p>
        )}
      </ExerciseCard>
    </DictationPage>
  );
}
