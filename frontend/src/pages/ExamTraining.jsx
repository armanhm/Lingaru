import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getExamHub, startExamTraining } from "../api/examPrep";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LIBRARY_SKY_LINK, LibraryHeader } from "../components/patterns/library";
import { LIBRARY_HOVER } from "../components/patterns/library/styles";
import { GLASS_FOCUS, cx } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import ExamSection from "./ExamSection";

/*
 * Where training starts (/exam-prep/:section/training). Reading and listening
 * are the section's own page, whose session then comes with tips; writing asks
 * which of the three tasks to work on, or takes up the text already open.
 * Learners of English have no training, nor does speaking: back to the hub.
 */
export default function ExamTraining() {
  const { user } = useAuth();
  const { section } = useParams();
  if (user?.target_language !== "fr" || !["CE", "CO", "EE"].includes(section)) {
    return <Navigate to="/exam-prep" replace />;
  }
  return section === "EE" ? <WritingStart /> : <ExamSection training />;
}

const CARD = cx(
  "glass flex h-full min-h-28 w-full cursor-pointer flex-col justify-between gap-3 rounded-lg p-4 text-left no-underline",
  "aria-disabled:cursor-default aria-disabled:opacity-60",
  LIBRARY_HOVER,
  GLASS_FOCUS,
);

function WritingStart() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [starting, setStarting] = useState(null); // the task's number
  const [problem, setProblem] = useState(null); // failed | inExam
  const startingRef = useRef(false);
  const mountedRef = useRef(false);
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    getExamHub()
      .then(({ data }) => live && setInfo(data.sections.find((s) => s.code === "EE") ?? {}))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  const markRetry = useRetryFocus({ failed, ready: info !== null, titleRef, messageRef });
  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const start = async (taskNumber) => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(taskNumber);
    setProblem(null);
    try {
      const { data } = await startExamTraining("EE", { taskNumber });
      if (mountedRef.current) {
        // The text a new one sent to marking: its page links to that marking.
        navigate(`/exam-prep/EE/training/${data.session_id}`, { state: { replaced: data.replaced_session_id } });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      startingRef.current = false;
      setStarting(null);
      setProblem(err?.response?.data?.code === "task_in_exam" ? "inExam" : "failed");
    }
  };

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("examTraining.loadFailed")} onRetry={retry} messageRef={messageRef} />;
  } else if (info === null) {
    body = <PageState kind="loading" />;
  } else if (!info.training_available) {
    body = <PageState kind="empty" message={t("examTraining.none")} />;
  } else {
    const open = info.unfinished_training;
    body = (
      <div className="space-y-4">
        {open && (
          <div className="glass rounded-panel px-5 py-5 sm:px-6">
            <p className="m-0 text-body text-fg">{t("examTraining.start.unfinished")}</p>
            <Link
              to={`/exam-prep/EE/training/${open.session_id}`}
              className={cx("mt-2 inline-flex min-h-11 items-center text-body font-semibold text-accent underline underline-offset-4", GLASS_FOCUS)}
            >
              {t("examTraining.start.resume")}
            </Link>
          </div>
        )}
        <div>
          <ul
            role="list"
            aria-label={t("examTraining.start.which")}
            className="m-0 grid list-none gap-3 p-0 sm:auto-rows-fr sm:grid-cols-3"
          >
            {info.exam_mode.tasks.map(({ task_number: n, word_min: min, word_max: max }) => (
              <li key={n}>
                <button type="button" onClick={() => start(n)} aria-disabled={starting ? "true" : undefined} className={CARD}>
                  <span className="block">
                    <span className="block text-body font-semibold text-fg">{t("examMode.writing.task", { n })}</span>{" "}
                    <span className="mt-1 block text-body text-fg">{t(`examTraining.start.task${n}`)}</span>
                  </span>{" "}
                  <span className="block text-small text-fg-2">
                    {starting === n ? t("examPrep.section.starting") : t("examTraining.start.words", { min, max })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div role="status">
            {problem === "inExam" && (
              <p className="glass m-0 mt-4 rounded-lg px-4 py-3 text-body text-fg">{t("examTraining.start.inExam")}</p>
            )}
          </div>
        </div>
        {problem === "failed" && <PageState kind="error" message={t("examTraining.start.failed")} />}
        {/* Training is not in the history: this is the way back to its marking. */}
        {info.last_training && (
          <Link to={`/exam-prep/EE/training/${info.last_training.session_id}`} className={LIBRARY_SKY_LINK}>
            {t("examTraining.start.last")}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={
          <Link to="/exam-prep" className={LIBRARY_SKY_LINK}>
            {t("examPrep.section.back")}
          </Link>
        }
        title={t("examTraining.writingTitle")}
        line={t("examTraining.start.line")}
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}
