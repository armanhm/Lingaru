import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getExamHub } from "../api/examPrep";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { isAvailable } from "../lib/featureAvailability";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const EXAMS = ["tef", "tcf"];
const FACTS = ["format", "scoring", "validity", "bestFor"];

/*
 * Exam prep, a library on the sky: the four sections of the TEF and the TCF
 * as tiles (each titled in French, with its skill, its counts and the
 * estimated level, the bar the level's place out of six), then what the two
 * exams are and what the CEFR levels mean, on glass. For a learner of
 * English, everything under the header is dimmed under Coming soon.
 */
export default function ExamPrepHub() {
  const { t } = useTranslation();
  const { user } = useAuth();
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
    sections = (
      <TileGrid label={t("examPrep.hub.sectionsLabel")}>
        {(hub.sections || []).map((s) => {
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
          return (
            <Tile
              key={s.code}
              title={t(`examPrep.sections.${s.code}.name`, { defaultValue: s.label || s.code })}
              lang="fr"
              status={status}
              progress={place >= 0 ? (place + 1) / CEFR_LEVELS.length : 0}
              to={`/exam-prep/${s.code}`}
            />
          );
        })}
      </TileGrid>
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
