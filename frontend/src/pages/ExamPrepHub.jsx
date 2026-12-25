import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { getExamHub } from "../api/examPrep";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { isAvailable } from "../lib/featureAvailability";
import { PageState } from "../components/patterns";
import { GLASS_FOCUS } from "../components/ui";
import { LIBRARY_PAGE, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";
import { LIBRARY_HOVER } from "../components/patterns/library/styles";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const EXAMS = ["tef", "tcf"];
const FACTS = ["format", "scoring", "validity", "bestFor"];
// The sections that have an exam mode (a timed test held by the server).
const EXAM_MODE_SECTIONS = ["CE", "CO", "EE"];

/*
 * Exam prep, a library on the sky: the four sections of the TEF and the TCF
 * as tiles (each titled in French, with its skill, its counts and the
 * estimated level, the bar the level's place out of six), then what the two
 * exams are and what the CEFR levels mean, on glass. For a learner of
 * English, everything under the header is dimmed under Coming soon. For a
 * learner of French, Reading, Listening and Writing each have, under their
 * tile, "Mode examen" (to its start screen) or, with a test unfinished,
 * "Reprendre"; then "Entraînement" (with help, without a timer) or, with a text
 * unfinished, a way back to it. Under those, small links start anew. The tiles
 * and each kind of action share their row across the sections, so they line up
 * whatever a section holds. Three lines above the tiles say what each way is for.
 */
export default function ExamPrepHub() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const french = user?.target_language === "fr";
  const [hub, setHub] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getExamHub()
      .then((res) => {
        if (live) setHub(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: hub !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setHub(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  let sections;
  if (failed) {
    sections = <PageState kind="error" message={t("examPrep.hub.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (hub === null) {
    sections = <PageState kind="loading" />;
  } else {
    const training = french && (hub.sections || []).some((s) => s.training_available);
    const rows = (hub.sections || []).map((s) => {
      const place = CEFR_LEVELS.indexOf(s.estimated_cefr);
      // A section the page has no name for has no skill either: no part
      // is left empty.
      const status = [
        t(`examPrep.sections.${s.code}.skill`, { defaultValue: "" }),
        t("examPrep.hub.exercises", { count: s.exercise_count ?? 0 }),
        t("examPrep.hub.sessions", { count: s.sessions_completed ?? 0 }),
        place >= 0 ? t("examPrep.hub.estimated", { level: s.estimated_cefr }) : t("examPrep.hub.notStarted"),
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        s,
        tile: (
          <Tile
            title={t(`examPrep.sections.${s.code}.name`, { defaultValue: s.label || s.code })}
            lang="fr"
            status={status}
            progress={place >= 0 ? (place + 1) / CEFR_LEVELS.length : 0}
            to={`/exam-prep/${s.code}`}
          />
        ),
        examAction: french && EXAM_MODE_SECTIONS.includes(s.code) && (s.unfinished_exam || s.exam_short_available),
        trainingAction: french && (s.unfinished_training || s.training_available),
      };
    });
    const withActions = rows.some((row) => row.examAction || row.trainingAction);
    sections = (
      <div className="space-y-4">
        {training && <ThreeWays />}
        {withActions ? (
          <ul role="list" aria-label={t("examPrep.hub.sectionsLabel")} className={SECTIONS_GRID}>
            {rows.map(({ s, tile, examAction, trainingAction }) => (
              <li key={s.code} className={SECTION_COLUMN}>
                {/* A section with no actions keeps its rows, empty: its tile is as high as its neighbours'. */}
                <div className="min-w-0 [&>a]:h-full">{tile}</div>
                <div>{examAction && <ExamModeAction section={s.code} unfinished={s.unfinished_exam} />}</div>
                <div>{trainingAction && <TrainingAction section={s.code} unfinished={s.unfinished_training} />}</div>
                <div className="flex flex-col">
                  {examAction && s.unfinished_exam && (
                    <Link to={`/exam-prep/${s.code}/exam/start`} className={SMALL_LINK}>
                      {t("examMode.hub.newTest")}
                    </Link>
                  )}
                  {trainingAction && s.unfinished_training && (
                    <Link to={`/exam-prep/${s.code}/training`} className={SMALL_LINK}>
                      {t("examTraining.hub.new")}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <TileGrid label={t("examPrep.hub.sectionsLabel")}>
            {rows.map(({ s, tile }) => (
              <div key={s.code} className="h-full [&>a]:h-full">
                {tile}
              </div>
            ))}
          </TileGrid>
        )}
      </div>
    );
  }

  const body = (
    <div className="space-y-10">
      {sections}
      <AboutExams />
      <CefrLevels />
    </div>
  );

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("examPrep.hub.eyebrow")}
        title={t("examPrep.hub.title")}
        line={t("examPrep.hub.line")}
        titleRef={titleRef}
      />
      <ComingSoonBadge available={isAvailable("exam_prep", user?.target_language)}>{body}</ComingSoonBadge>
    </div>
  );
}

// The sections side by side (two by two below lg), four rows each: the tile, exam
// mode, training, the small links. The rows are the grid's own (subgrid), as high
// as the tallest of a kind.
const SECTIONS_GRID = "m-0 grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0 lg:grid-cols-4";
const SECTION_COLUMN = "row-span-4 grid min-w-0 grid-rows-subgrid";
const ACTION =
  "glass block h-full w-full min-h-11 rounded-lg px-3 py-2 text-left no-underline " + LIBRARY_HOVER + " " + GLASS_FOCUS;
const SMALL_LINK =
  "inline-flex min-h-9 items-center self-start rounded-sm px-1 text-small text-fg-2 underline underline-offset-2 " +
  GLASS_FOCUS;

// Minutes left of a running test by the device's clock (the page itself
// corrects with the server's), rounded up, at least one.
const minutesLeft = (deadlineAt) => Math.max(1, Math.ceil((Date.parse(deadlineAt) - Date.now()) / 60000));

// What "Reprendre" says under its name: untimed, paused with the time it
// stopped at, or the time left of a running test.
function resumeLine(t, { timed, paused, remaining_seconds, deadline_at }) {
  if (timed === false) return t("examMode.hub.untimed");
  if (paused) return t("examMode.hub.pausedLeft", { minutes: Math.max(1, Math.ceil(remaining_seconds / 60)) });
  return t("examMode.hub.timeLeft", { minutes: minutesLeft(deadline_at) });
}

// "Mode examen" under a tile: a link to the start screen. With a test already
// unfinished it is "Reprendre", a link back to that test; a small "Nouvelle
// épreuve" further down then leads to the start screen, which says the old one will end.
function ExamModeAction({ section, unfinished }) {
  const { t } = useTranslation();
  return (
    <Link to={`/exam-prep/${section}/exam/${unfinished ? unfinished.session_id : "start"}`} className={ACTION}>
      <span lang="fr" className="block text-body font-semibold text-fg">
        {t(unfinished ? "examMode.hub.resume" : "examMode.hub.start")}
      </span>{" "}
      <span className="block text-small text-fg-2">
        {unfinished
          ? resumeLine(t, unfinished)
          : t(section === "EE" ? "examMode.hub.startLineWriting" : "examMode.hub.startLine")}
      </span>
    </Link>
  );
}

// Training under a tile, below exam mode: a link to where it starts or, with a
// text unfinished, back to that text.
function TrainingAction({ section, unfinished }) {
  const { t } = useTranslation();
  const start = `/exam-prep/${section}/training`;
  return (
    <Link to={unfinished ? `${start}/${unfinished.session_id}` : start} className={ACTION}>
      <span lang="fr" className="block text-body font-semibold text-fg">
        {t(unfinished ? "examTraining.hub.resume" : "examTraining.hub.start")}
      </span>{" "}
      <span className="block text-small text-fg-2">
        {t(unfinished ? "examTraining.hub.resumeLine" : "examTraining.hub.startLine")}
      </span>
    </Link>
  );
}

// The three ways to practise, one line each: the tiles' exercises (named in the
// interface's language) and the two actions, whose names are French.
function ThreeWays() {
  return (
    <div className="glass rounded-lg px-4 py-3 text-body text-fg">
      {["practiceMeans", "examMeans", "trainingMeans"].map((key, i) => (
        <p key={key} className={i ? "m-0 mt-1" : "m-0"}>
          <Trans
            i18nKey={`examTraining.hub.${key}`}
            components={{ name: <strong lang={i ? "fr" : undefined} className="font-semibold" /> }}
          />
        </p>
      ))}
    </div>
  );
}

// The TEF and the TCF side by side on wide screens, one height; on a phone
// each panel keeps its own.
function AboutExams() {
  const { t } = useTranslation();
  return (
    <section>
      <h2 className="m-0 text-h3 text-fg">{t("examPrep.hub.aboutTitle")}</h2>
      <p className="m-0 mt-2 text-body text-fg">{t("examPrep.hub.aboutLine")}</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2 lg:auto-rows-fr">
        {EXAMS.map((exam) => (
          <ExamPanel key={exam} exam={exam} />
        ))}
      </div>
    </section>
  );
}

function ExamPanel({ exam }) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="glass h-full rounded-panel p-5">
      <h3 id={headingId} className="m-0 text-h3 text-fg">
        {exam.toUpperCase()}
      </h3>
      <p lang="fr" className="m-0 mt-1 text-small text-fg-2">
        {t(`examPrep.hub.${exam}.name`)}
      </p>
      <p lang="fr" className="m-0 mt-1 text-small font-medium text-fg-2">
        {t(`examPrep.hub.${exam}.issuer`)}
      </p>
      <p className="m-0 mt-4 text-body text-fg">{t(`examPrep.hub.${exam}.about`)}</p>
      <dl className="m-0 mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-small">
        {FACTS.map((fact) => (
          <div key={fact} className="contents">
            <dt className="text-fg-2">{t(`examPrep.hub.facts.${fact}`)}</dt>
            <dd className="m-0 font-medium text-fg">{t(`examPrep.hub.${exam}.${fact}Value`)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// The six CEFR levels, small glass panels of one height.
function CefrLevels() {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section>
      <h2 id={headingId} className="m-0 text-h3 text-fg">
        {t("examPrep.hub.levelsTitle")}
      </h2>
      <ul
        role="list"
        aria-labelledby={headingId}
        className="m-0 mt-4 grid list-none auto-rows-fr grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-6"
      >
        {CEFR_LEVELS.map((level) => (
          <li key={level} className="glass h-full rounded-lg p-3">
            <span data-level className="block text-h3 text-fg">
              {level}
            </span>
            <span className="mt-1 block text-small font-medium text-fg">{t(`examPrep.hub.levels.${level}.label`)}</span>
            <span className="mt-1 block text-small text-fg-2">{t(`examPrep.hub.levels.${level}.line`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
