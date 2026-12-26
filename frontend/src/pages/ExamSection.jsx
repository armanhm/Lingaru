import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getExamExercises, startExamSession, startExamTraining } from "../api/examPrep";
import { holdSession } from "../lib/heldSession";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { Button } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LIBRARY_SKY_LINK, LibraryHeader } from "../components/patterns/library";
import { serverText } from "../lib/serverText";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const SECTIONS = ["CO", "CE", "EE", "EO"];

/*
 * One exam section, a library on the sky: the section's French name, its
 * line and the six levels as chips (the level lives in the address,
 * `?level=B1`, A1 when there is none), then the level's exercises as glass
 * rows and Start. A session takes only some of them: a line says how many,
 * and the rows say which are next (`in_next_session`). Start asks for a session
 * once, however fast it is pressed, keeps focus while it starts, stores the
 * session where the exercise page reads it and goes there; a start that settles
 * after the learner left stores nothing and goes nowhere.
 *
 * With `training` (ExamTraining.jsx, reading and listening) the page is the same
 * and says it is training: the session it starts comes with a tip per question.
 */
export default function ExamSection({ training = false }) {
  const { t } = useTranslation();
  const { section } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked = params.get("level");
  const level = CEFR_LEVELS.includes(asked) ? asked : "A1";
  const known = SECTIONS.includes(section);

  const [attempt, setAttempt] = useState(0);
  // The last answer, with the request it answers: while it is not this
  // request's, the list is loading.
  const [result, setResult] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(false);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  const request = `${section}|${level}|${attempt}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    getExamExercises(section, level)
      .then((res) => {
        if (live) setResult({ request, exercises: res.data || [] });
      })
      .catch(() => {
        if (live) setResult({ request, failed: true });
      });
    return () => {
      live = false;
    };
  }, [section, level, request]);

  const current = result?.request === request ? result : null;
  const failed = Boolean(current?.failed);
  const exercises = current && !current.failed ? current.exercises : null;
  const taken = exercises?.filter((ex) => ex.in_next_session !== false).length ?? 0;
  const choosing = exercises !== null && taken < exercises.length;

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: exercises !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setAttempt((a) => a + 1);
  }, [markRetry]);

  // While a session starts, the level shown is the session's: it stays.
  const chooseLevel = (next) => {
    if (startingRef.current) return;
    const nextParams = new URLSearchParams(params);
    nextParams.set("level", next);
    setStartError(null);
    setParams(nextParams, { replace: true });
  };

  const handleStart = async () => {
    if (startingRef.current || !exercises?.length) return;
    startingRef.current = true;
    setStarting(true);
    setStartError(null);
    try {
      const res = await (training
        ? startExamTraining(section, { level })
        : startExamSession(section, level, "practice"));
      if (!mountedRef.current) return;
      holdSession("exam", res.data);
      navigate(`/exam-prep/${section}/${res.data.session_id}`);
    } catch (err) {
      if (!mountedRef.current) return;
      setStartError(serverText(err?.response?.data?.detail) || t("examPrep.section.startError"));
      startingRef.current = false;
      setStarting(false);
    }
  };

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("examPrep.section.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (exercises === null) {
    body = <PageState kind="loading" />;
  } else if (exercises.length === 0) {
    body = <PageState kind="empty" message={t("examPrep.section.empty", { level })} />;
  } else {
    body = (
      <>
        {choosing && (
          <p className="m-0 mb-4 text-small text-fg">{t("examPrep.section.perSession", { count: taken })}</p>
        )}
        <ol role="list" aria-label={t("examPrep.section.exercises")} className="m-0 list-none space-y-2 p-0">
          {exercises.map((ex, i) => (
            <li key={ex.id} className="glass flex items-center gap-3 rounded-lg p-4">
              <span aria-hidden="true" className="w-6 shrink-0 text-body font-semibold text-fg-2">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span lang="fr" className="block text-body font-semibold text-fg [overflow-wrap:anywhere]">
                  {ex.title}
                </span>
                <span className="mt-0.5 block text-small text-fg-2">{metaOf(ex, t, choosing)}</span>
              </span>
              <span className="shrink-0 text-small font-medium text-fg-2">{ex.cefr_level}</span>
            </li>
          ))}
        </ol>
        <div className="mt-6 space-y-4">
          {startError && <PageState kind="error" message={startError} />}
          <Button
            onClick={handleStart}
            aria-disabled={starting ? "true" : undefined}
            className="w-full sm:w-auto"
          >
            {starting
              ? t("examPrep.section.starting")
              : t(training ? "examTraining.questions.start" : "examPrep.section.start", { count: taken })}
          </Button>
        </div>
      </>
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
        title={<span lang="fr">{known ? t(`examPrep.sections.${section}.name`) : section}</span>}
        line={training ? t("examTraining.questions.line") : known ? t(`examPrep.sections.${section}.line`) : undefined}
        filters={{
          label: t("examPrep.section.level"),
          options: CEFR_LEVELS.map((l) => ({ value: l, label: l })),
          value: level,
          onChange: chooseLevel,
        }}
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}

// "3 questions · about 5 min"; a part with nothing to say is left out, as the questions
// of a writing or speaking exercise. While the session takes only some of the exercises
// (`choosing`), the next ones say so.
function metaOf(ex, t, choosing) {
  const minutes = Math.ceil((ex.time_limit_seconds || 0) / 60);
  return [
    ex.question_count > 0 && t("examPrep.section.questions", { count: ex.question_count }),
    minutes > 0 && t("examPrep.section.minutes", { minutes }),
    choosing && ex.in_next_session && t("examPrep.section.next"),
  ]
    .filter(Boolean)
    .join(" · ");
}
