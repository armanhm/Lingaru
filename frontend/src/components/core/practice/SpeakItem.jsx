import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { transcribeAudio } from "../../../api/media";
import { useAnsweredFocus } from "../../../hooks/useAnsweredFocus";
import useVoiceRecorder from "../../../hooks/useVoiceRecorder";
import { draftsLife, dropDraft, keepDraft, readDraft } from "../../../lib/sessionDrafts";
import { PronunciationIcon } from "../../icons";
import { Button } from "../../ui";
import PracticeMark from "./PracticeMark";
import { MAX_CHARS } from "./WriteItem";
import { sendErrorKey, usePracticeAnswer } from "./usePracticeAnswer";

/*
 * The speaking item of today's session: the prompt in French, a record button
 * with a running time (recording stops by itself at 90 seconds), then "What we
 * heard:" with the transcript, read only, and "Send for marking", "Record
 * again" and "Not today". The audio is only sent to be written down; the
 * transcript is what is marked, kept as a draft in memory (lib/sessionDrafts)
 * until it is sent, so leaving the page does not lose it. An empty or failed transcript asks for a new
 * recording; a 429 says there were too many recordings. No follow-up panel
 * and no "not useful" toggle.
 * `onAnswer(itemId, answer)` hears of each stored answer (sent or skipped).
 */

export const MAX_SECONDS = 90;

function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// The line for a failed transcription: throttled, or nothing heard.
function transcribeErrorKey(err) {
  return err?.response?.status === 429 ? "today.speak.throttled" : "today.speak.empty";
}

export default function SpeakItem({ sessionId, item, onAnswer }) {
  const { t } = useTranslation();
  const promptId = useId();
  const { answer, stalled, submit } = usePracticeAnswer(item.answer);
  const { isRecording, startRecording, stopRecording } = useVoiceRecorder();
  const [seconds, setSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState(() => readDraft(sessionId, item.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const alertRef = useRef(null);
  const heardRef = useRef(null);
  // The transcript that was already there when the page opened takes no focus.
  const restored = useRef(transcript);
  const { answeredRef: sentRef, formProps, sending } = useAnsweredFocus(answer);

  // The page follows the answer too (Today's line and plan).
  useEffect(() => {
    if (answer) onAnswer?.(item.id, answer);
  }, [answer, item.id, onAnswer]);

  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (transcript && transcript !== restored.current) heardRef.current?.focus();
  }, [transcript]);

  // The microphone is let go when the item leaves the page mid-recording, and
  // also when it leaves while the browser still asks for the microphone: the
  // recording that starts after that is stopped at once.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void stopRecording();
    };
  }, [stopRecording]);

  const finish = useCallback(async () => {
    const blob = await stopRecording();
    if (!blob) return;
    setTranscribing(true);
    const life = draftsLife();
    try {
      const { data } = await transcribeAudio(blob);
      const text = (data?.transcription || "").trim().slice(0, MAX_CHARS);
      if (text) {
        keepDraft(sessionId, item.id, text, life);
        setTranscript(text);
      } else {
        setError("today.speak.empty");
      }
    } catch (err) {
      setError(transcribeErrorKey(err));
    } finally {
      setTranscribing(false);
    }
  }, [stopRecording, sessionId, item.id]);

  // The running time; at 90 seconds the recording stops by itself.
  useEffect(() => {
    if (!isRecording) return undefined;
    let elapsed = 0;
    const timer = setInterval(() => {
      elapsed += 1;
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) {
        clearInterval(timer);
        finish();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording, finish]);

  const record = async () => {
    setError(null);
    restored.current = "";
    dropDraft(sessionId, item.id);
    setTranscript("");
    setSeconds(0);
    try {
      await startRecording();
    } catch {
      if (mounted.current) setError("today.speak.noMic");
      return;
    }
    if (!mounted.current) void stopRecording();
  };

  const send = async (body) => {
    sending();
    setBusy(true);
    setError(null);
    try {
      await submit(sessionId, item.id, body);
    } catch (err) {
      setError(sendErrorKey(err));
      setBusy(false);
    }
  };

  let controls;
  if (isRecording) {
    controls = (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={finish}>
          <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-pen" />
          {t("today.speak.stop")}
        </Button>
        <span className="text-small tabular-nums text-fg-2">{t("today.speak.recording", { time: clock(seconds) })}</span>
      </div>
    );
  } else if (transcribing) {
    controls = (
      <p role="status" className="m-0 text-small text-fg-2">
        {t("today.speak.transcribing")}
      </p>
    );
  } else if (transcript) {
    controls = (
      <div className="min-w-0">
        <div ref={heardRef} tabIndex={-1} className="focus:outline-hidden">
          <p className="m-0 mb-1 text-small text-fg-2">{t("today.speak.heard")}</p>
          <p
            lang="fr"
            className="m-0 max-w-[70ch] whitespace-pre-wrap break-words rounded-[6px] border border-line-soft bg-card px-3 py-2 text-body leading-[1.5] text-fg"
          >
            {transcript}
          </p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => send({ text: transcript })}>
            {t("today.mark.send")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={record}>
            {t("today.speak.recordAgain")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => send({ skip: true })}>
            {t("today.mark.skip")}
          </Button>
        </div>
      </div>
    );
  } else {
    controls = (
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={record} iconLeft={<PronunciationIcon size={18} />}>
          {t("today.speak.record")}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => send({ skip: true })}>
          {t("today.mark.skip")}
        </Button>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <p id={promptId} lang="fr" className="m-0 mb-3 max-w-[70ch] text-body leading-[1.5] text-fg">
        {item.prompt}
      </p>
      {answer ? (
        <PracticeMark
          ref={sentRef}
          answer={answer}
          target={item.target}
          stalled={stalled}
          givenLabel={t("today.speak.heard")}
        />
      ) : (
        <div role="group" aria-labelledby={promptId} {...formProps} className="min-w-0">
          {controls}
          {error && (
            <p ref={alertRef} tabIndex={-1} role="alert" className="m-0 mt-2 text-small text-err focus:outline-hidden">
              {t(error)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
