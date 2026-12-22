import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getExamHub, startExamMode } from "../api/examPrep";
import { PlainLayer, PRIMARY, SECONDARY } from "../components/exam";
import { cx } from "../components/ui/cx";

// The sections that have an exam mode.
const SECTIONS = ["CE", "CO"];
const LINK = "text-exam-accent underline focus-visible:outline-2 focus-visible:outline-exam-accent";

/*
 * The start screen of exam mode (/exam-prep/:section/exam/start, reading and
 * listening), in the exam's plain layer: what the test is, the timer choice
 * (with timer by default, saying how long the test lasts, from the server's
 * sizes) and "Commencer". With a test of this section still
 * unfinished, it says that a new one ends it, and links back to it.
 */
export default function ExamStart() {
  const { t } = useTranslation();
  const { section } = useParams();
  const known = SECTIONS.includes(section);
  const [hub, setHub] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!known) return undefined;
    let live = true;
    getExamHub()
      .then(({ data }) => live && setHub(data))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [known, attempt]);

  const retry = () => {
    setFailed(false);
    setAttempt((a) => a + 1);
  };

  const info = hub?.sections?.find((s) => s.code === section);
  let content;
  // Nothing to start unless the server can draw a short test here (not for a
  // learner of English, nor a section with nothing to draw).
  if (!known || (hub && !(info?.exam_short_available && info.exam_mode))) {
    content = <Problem message={t("examMode.page.notFound")} />;
  } else if (failed) {
    content = <Problem message={t("examMode.page.loadFailed")} onRetry={retry} />;
  } else if (!hub) {
    content = (
      <p role="status" className="text-body text-exam-ink-2">
        {t("examMode.page.loading")}
      </p>
    );
  } else {
    content = <StartForm section={section} info={info} />;
  }

  return <PlainLayer section={section}>{content}</PlainLayer>;
}

function BackLink() {
  const { t } = useTranslation();
  return (
    <Link to="/exam-prep" className={cx(SECONDARY, "no-underline")}>
      {t("examMode.start.back")}
    </Link>
  );
}

function Problem({ message, onRetry }) {
  const { t } = useTranslation();
  return (
    <>
      <p role="alert" className="text-body text-exam-ink">
        {message}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        {onRetry && (
          <button type="button" onClick={onRetry} className={PRIMARY}>
            {t("examMode.page.retry")}
          </button>
        )}
        <BackLink />
      </div>
    </>
  );
}

function StartForm({ section, info }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [timed, setTimed] = useState(true);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState(null);
  const unfinished = info.unfinished_exam;
  const { max_questions: questions, seconds_per_question: perQuestion } = info.exam_mode;
  const minutes = Math.ceil((questions * perQuestion) / 60);

  const start = async (e) => {
    e.preventDefault();
    if (starting) return;
    setStarting(true);
    setProblem(null);
    try {
      const { data } = await startExamMode(section, { timed });
      navigate(`/exam-prep/${section}/exam/${data.session_id}`);
    } catch (err) {
      setProblem(err?.response?.data?.code === "audio_not_ready" ? "audioNotReady" : "startFailed");
      setStarting(false);
    }
  };

  return (
    <form onSubmit={start}>
      <p className="text-body font-medium text-exam-ink">
        {t("examMode.start.size", { count: questions })}
      </p>
      {unfinished && (
        <div className="mt-4 rounded-md border border-exam-line bg-exam-pick px-3 py-2">
          <p className="text-body text-exam-ink">{t("examMode.start.unfinished")}</p>
          <p className="mt-2 text-body">
            <Link to={`/exam-prep/${section}/exam/${unfinished.session_id}`} className={LINK}>
              {t("examMode.start.resume")}
            </Link>
          </p>
        </div>
      )}
      <fieldset className="mt-6">
        <legend className="text-small font-semibold text-exam-ink-2">{t("examMode.start.timer")}</legend>
        <div className="mt-2 grid gap-2">
          <Choice checked={timed} onChoose={() => setTimed(true)} name="timed" line={t("examMode.start.timedLine", { minutes })} />
          <Choice
            checked={!timed}
            onChoose={() => setTimed(false)}
            name="untimed"
            line={t("examMode.start.untimedLine")}
          />
        </div>
      </fieldset>
      {problem && (
        <p role="alert" className="mt-4 rounded-md border-2 border-exam-bad px-3 py-2 text-body text-exam-bad">
          {t(`examMode.hub.${problem}`)}
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-between gap-3">
        <BackLink />
        <button type="submit" disabled={starting} className={PRIMARY}>
          {t("examMode.start.start")}
        </button>
      </div>
    </form>
  );
}

// One of the two timer choices: a radio with its name and what it means.
function Choice({ checked, onChoose, name, line }) {
  const { t } = useTranslation();
  const nameId = useId();
  const lineId = useId();
  return (
    <label
      className={cx(
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border px-3 py-2",
        checked ? "border-exam-accent bg-exam-pick" : "border-exam-line bg-exam-pane",
      )}
    >
      <input
        type="radio"
        name="timer"
        checked={checked}
        onChange={onChoose}
        aria-labelledby={nameId}
        aria-describedby={lineId}
        className="mt-1 size-4 accent-exam-accent"
      />
      <span>
        <span id={nameId} className="block text-body font-medium text-exam-ink">
          {t(`examMode.start.${name}`)}
        </span>
        <span id={lineId} className="block text-small text-exam-ink-2">
          {line}
        </span>
      </span>
    </label>
  );
}
