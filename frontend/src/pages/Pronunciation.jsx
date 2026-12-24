import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import client from "../api/client";
import { checkPronunciation } from "../api/media";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "../components/ui";
import { PageState } from "../components/patterns";
import AudioPlayButton from "../components/AudioPlayButton";
import { PronunciationIcon } from "../components/icons";
import {
  ExerciseBar,
  ExerciseCard,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * Pronunciation (/practice/pronunciation), on the Exercise pattern: one
 * word at a time, with how it sounds and what it means. The learner can
 * listen to it, then records themselves saying it; the recording is scored
 * by the server. Leaving while recording stops the recorder without sending
 * and turns the microphone off.
 * French only for now: a learner of English is sent to the assistant.
 */

const BACK_TO = "/practice";

// The score's colour, by the same thresholds as before. The number is text,
// the colour only adds to it.
function scoreTone(score) {
  if (score >= 0.8) return "text-ok";
  if (score >= 0.5) return "text-warn";
  return "text-err";
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function PronunciationPage({ children }) {
  const { t } = useTranslation();
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("practice.pronunciation.title")} backTo={BACK_TO} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

export default function Pronunciation() {
  const { user } = useAuth();
  return user?.target_language === "en" ? <ComingSoon /> : <Speak />;
}

function ComingSoon() {
  const { t } = useTranslation();
  const lineId = useId();
  return (
    <PronunciationPage>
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
                  {t("practice.pronunciation.openAssistant")}
                </Link>
                <Link to={BACK_TO} className={EXERCISE_ACTION.secondary}>
                  {t("common.backToPractice")}
                </Link>
              </div>
            </>
          }
        />
      </ExerciseCard>
    </PronunciationPage>
  );
}

function Speak() {
  const { t } = useTranslation();
  const cardId = useId();
  const [word, setWord] = useState(null);
  const [loadError, setLoadError] = useState(null);   // the server's detail, or "" for our own line
  const [attempt, setAttempt] = useState(0);
  const [recording, setRecording] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [result, setResult] = useState(null);
  const [micProblem, setMicProblem] = useState(null);  // null | "denied" | "other"
  const [checkError, setCheckError] = useState(null);  // as loadError, for a failed check

  // The microphone's stream and its recorder while a recording is on, so a
  // stop or leaving can end them.
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  // True while the browser is asking for the microphone: a second press does
  // not open a second stream.
  const askingRef = useRef(false);
  // False once the page is gone: a microphone granted or a score that comes
  // back after the learner left is dropped (and the microphone turned off).
  const aliveRef = useRef(true);
  // Set by Next word and Retry: once the word (or the error again) shows, the
  // card takes focus, as the button that had it is gone. Reset once used.
  const steppedRef = useRef(false);

  // Asks the card to take focus after the next render: after a score, Try
  // again, Next word or a Retry, each of which removes the control that had
  // focus. Never on the first load.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null; // stop without sending
        if (recorder.state !== "inactive") recorder.stop();
      }
      stopTracks(streamRef.current);
      recorderRef.current = null;
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    client
      .get("/content/vocabulary/random/")
      .then((res) => {
        if (!cancelled) setWord(res.data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.response?.data?.detail || "");
      })
      .finally(() => {
        if (cancelled || !steppedRef.current) return;
        steppedRef.current = false;
        focusCard();
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, focusCard]);

  // Next word and Retry: a new word.
  const loadWord = useCallback(() => {
    steppedRef.current = true;
    setWord(null);
    setLoadError(null);
    setResult(null);
    setMicProblem(null);
    setCheckError(null);
    setAttempt((a) => a + 1);
  }, []);

  const submit = useCallback(
    async (blob, target) => {
      setAnalysing(true);
      try {
        const res = await checkPronunciation(blob, target.french, target.id);
        if (aliveRef.current) setResult(res.data);
      } catch (err) {
        if (aliveRef.current) setCheckError(err.response?.data?.detail || "");
      } finally {
        if (aliveRef.current) {
          setAnalysing(false);
          focusCard();
        }
      }
    },
    [focusCard],
  );

  const startRecording = useCallback(async () => {
    if (!word || askingRef.current || recorderRef.current) return;
    const target = word;
    setMicProblem(null);
    setCheckError(null);
    askingRef.current = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      askingRef.current = false;
      if (!aliveRef.current) return;
      const denied = err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError";
      setMicProblem(denied ? "denied" : "other");
      return;
    }
    askingRef.current = false;
    if (!aliveRef.current) {
      stopTracks(stream);
      return;
    }
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm",
      });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stopTracks(stream);
        streamRef.current = null;
        recorderRef.current = null;
        submit(new Blob(chunksRef.current, { type: "audio/webm" }), target);
      };
      streamRef.current = stream;
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      stopTracks(stream);
      streamRef.current = null;
      recorderRef.current = null;
      setMicProblem("other");
    }
  }, [word, submit]);

  const stopRecording = useCallback(() => {
    setRecording(false);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const tryAgain = useCallback(() => {
    setResult(null);
    focusCard();
  }, [focusCard]);

  // The bar stays in every state, so Leave is always there; the card changes.
  if (loadError !== null) {
    return (
      <PronunciationPage>
        <ExerciseCard labelledBy={cardId}>
          <PageState
            kind="error"
            on="panel"
            id={cardId}
            message={loadError || t("practice.pronunciation.loadError")}
            onRetry={loadWord}
          />
        </ExerciseCard>
      </PronunciationPage>
    );
  }

  if (!word) {
    return (
      <PronunciationPage>
        <PageState kind="loading" className="py-16 text-center" />
      </PronunciationPage>
    );
  }

  const problem =
    micProblem === "denied" ? t("practice.pronunciation.denied")
    : micProblem === "other" ? t("practice.pronunciation.micError")
    : checkError !== null ? checkError || t("practice.pronunciation.checkError")
    : null;

  return (
    <PronunciationPage>
      <ExerciseCard labelledBy={cardId}>
        <p id={cardId} lang="fr" className="m-0 text-h1 break-words text-fg sm:text-display">
          {word.french}
        </p>
        {word.pronunciation && (
          <p className="m-0 mt-2 text-body break-words text-fg-2">{`/${word.pronunciation}/`}</p>
        )}
        {word.english && (
          <p lang="en" className="m-0 mt-1 text-body break-words text-fg-2">{word.english}</p>
        )}
        <div className="mt-6 flex justify-center">
          <AudioPlayButton text={word.french} lang="fr" label={t("practice.pronunciation.listen")} showLabel />
        </div>

        {!result ? (
          <div className="mt-8">
            {problem && (
              <p role="alert" className="m-0 mx-auto mb-4 max-w-sm text-small text-err">
                {problem}
              </p>
            )}
            {analysing ? (
              <p role="status" className="m-0 text-small text-fg-2">
                {t("practice.pronunciation.analysing")}
              </p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={recording ? stopRecording : startRecording}
                  className={cx(EXERCISE_ACTION.primary, "gap-2")}
                >
                  <PronunciationIcon mono size={20} />
                  {t(recording ? "practice.pronunciation.stop" : "practice.pronunciation.record")}
                </button>
                {!recording && (
                  <p className="m-0 mt-3 text-small text-fg-2">{t("practice.pronunciation.recordHint")}</p>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="mt-8 border-t border-(--glass-edge) pt-6">
            <p className="m-0 flex flex-wrap items-baseline justify-center gap-x-2">
              <span className={cx("text-h1 font-semibold tabular-nums", scoreTone(result.accuracy_score))}>
                {Math.round(result.accuracy_score * 100)}%
              </span>
              <span className="text-body text-fg-2">{t("practice.pronunciation.accuracy")}</span>
            </p>
            <div className="mx-auto mt-4 flex max-w-sm flex-col gap-1 text-left">
              <p className="m-0 text-body break-words text-fg">
                <span className="text-small font-medium text-fg-2">{t("practice.pronunciation.heard")}</span>{" "}
                <span lang="fr">{result.transcription}</span>
              </p>
              <p className="m-0 text-body break-words text-fg">
                <span className="text-small font-medium text-fg-2">{t("practice.pronunciation.expected")}</span>{" "}
                <span lang="fr">{result.expected_text}</span>
              </p>
              {result.feedback && <p className="m-0 mt-2 text-body text-fg-2">{result.feedback}</p>}
            </div>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={tryAgain} className={EXERCISE_ACTION.secondary}>
                {t("practice.pronunciation.tryAgain")}
              </button>
              <button type="button" onClick={loadWord} className={EXERCISE_ACTION.primary}>
                {t("practice.pronunciation.next")}
              </button>
            </div>
          </div>
        )}
      </ExerciseCard>
    </PronunciationPage>
  );
}
