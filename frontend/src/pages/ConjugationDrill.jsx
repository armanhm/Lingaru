import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getConjugationVerbs, checkConjugation } from "../api/progress";
import { useAuth } from "../contexts/AuthContext";
import { Field, Input, Select, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { StruckAnswer } from "../components/patterns/StruckAnswer";
import {
  ExerciseBar,
  ExerciseCard,
  ExerciseEnd,
  ExerciseFeedback,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * Conjugation (/practice/conjugation), on the Exercise pattern: pick a verb
 * and a tense, then type its form for each of the six pronouns in turn. Each
 * answer is checked by the server; the end shows the score and every answer.
 * ?verb=<verb> in the address starts the drill at once with that verb.
 * French only for now: a learner of English is sent to the assistant.
 */

const SUBJECTS = ["je", "tu", "il/elle", "nous", "vous", "ils/elles"];
const BACK_TO = "/practice";

function DrillPage({ done = 0, total = 0, children }) {
  const { t } = useTranslation();
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("practice.conjugation.title")} done={done} total={total} backTo={BACK_TO} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

export default function ConjugationDrill() {
  const { user } = useAuth();
  return user?.target_language === "en" ? <ComingSoon /> : <Drill />;
}

function ComingSoon() {
  const { t } = useTranslation();
  const lineId = useId();
  return (
    <DrillPage>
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
                  {t("practice.conjugation.openAssistant")}
                </Link>
                <Link to={BACK_TO} className={EXERCISE_ACTION.secondary}>
                  {t("common.backToPractice")}
                </Link>
              </div>
            </>
          }
        />
      </ExerciseCard>
    </DrillPage>
  );
}

function Drill() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const cardId = useId();
  const [verbs, setVerbs] = useState([]);
  const [tenses, setTenses] = useState([]);
  const [selectedVerb, setSelectedVerb] = useState("");
  const [selectedTense, setSelectedTense] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);   // the server's detail, or "" for our own line
  const [attempt, setAttempt] = useState(0);

  const [currentSubjectIndex, setCurrentSubjectIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [checkError, setCheckError] = useState(null);  // as loadError, for a failed check
  const [results, setResults] = useState([]);
  const [drilling, setDrilling] = useState(false);

  // One answer at a time: a second Check before the first comes back is
  // ignored, so a double press sends and records one answer.
  const submittingRef = useRef(false);
  // Set by a Retry: once the verbs (or the error again) show, the card takes
  // focus, as the Retry button is gone.
  const steppedRef = useRef(false);
  // Asks the card to take focus after the next render: after an answer, the
  // end, a Retry or Again, each of which removes the control that had focus.
  // A new pronoun's field takes focus itself (autoFocus) instead.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  const startDrill = useCallback(() => {
    setDrilling(true);
    setCurrentSubjectIndex(0);
    setResults([]);
    setFeedback(null);
    setCheckError(null);
    setAnswer("");
  }, []);

  // A known ?verb= starts the drill at once, in the first tense.
  useEffect(() => {
    const paramVerb = searchParams.get("verb");
    getConjugationVerbs()
      .then((res) => {
        const { verbs: loaded, tenses: loadedTenses } = res.data;
        setVerbs(loaded);
        setTenses(loadedTenses);
        const known = paramVerb && loaded.includes(paramVerb);
        if (known) setSelectedVerb(paramVerb);
        else if (loaded.length > 0) setSelectedVerb(loaded[0]);
        if (loadedTenses.length > 0) {
          setSelectedTense(loadedTenses[0]);
          if (known) startDrill();
        }
      })
      .catch((err) => setLoadError(err.response?.data?.detail || ""))
      .finally(() => {
        setLoading(false);
        if (steppedRef.current) focusCard();
      });
  }, [searchParams, attempt, focusCard, startDrill]);

  const retryLoad = useCallback(() => {
    steppedRef.current = true;
    setLoadError(null);
    setLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  // Again, at the end: the same verb and tense from the first pronoun.
  const again = useCallback(() => {
    startDrill();
    focusCard();
  }, [startDrill, focusCard]);

  const handleSubmit = useCallback(
    async (e) => {
      e.preventDefault();
      const given = answer.trim();
      if (!given || submittingRef.current) return;
      submittingRef.current = true;
      const subject = SUBJECTS[currentSubjectIndex];
      try {
        const res = await checkConjugation(selectedVerb, selectedTense, subject, given);
        setCheckError(null);
        setFeedback({ ...res.data, given });
        setResults((prev) => [...prev, { subject, answer: given, ...res.data }]);
        focusCard();
      } catch (err) {
        // Nothing is recorded: the answer stays in its field to check again.
        setCheckError(err.response?.data?.detail || "");
      } finally {
        submittingRef.current = false;
      }
    },
    [answer, currentSubjectIndex, selectedVerb, selectedTense, focusCard],
  );

  const handleNext = useCallback(() => {
    setFeedback(null);
    setCheckError(null);
    setAnswer("");
    if (currentSubjectIndex + 1 < SUBJECTS.length) {
      setCurrentSubjectIndex((prev) => prev + 1);
    } else {
      setDrilling(false);
      focusCard();
    }
  }, [currentSubjectIndex, focusCard]);

  // While the result shows, Enter or Space goes on (Escape is the bar's).
  const keys = useMemo(() => {
    if (!drilling || !feedback) return {};
    const next = (e) => {
      e.preventDefault();
      handleNext();
    };
    return { Enter: next, " ": next };
  }, [drilling, feedback, handleNext]);
  useExerciseKeys({ bindings: keys });

  // The bar stays in every state, so Leave is always there; the card changes.
  if (loading) {
    return (
      <DrillPage>
        <PageState kind="loading" className="py-16 text-center" />
      </DrillPage>
    );
  }

  if (loadError !== null) {
    return (
      <DrillPage>
        <ExerciseCard labelledBy={cardId}>
          <PageState
            kind="error"
            on="panel"
            id={cardId}
            message={loadError || t("practice.conjugation.loadError")}
            onRetry={retryLoad}
          />
        </ExerciseCard>
      </DrillPage>
    );
  }

  // The end: the score, then each pronoun's answer.
  if (!drilling && results.length > 0) {
    const right = results.filter((r) => r.is_correct).length;
    return (
      <DrillPage>
        <ExerciseEnd
          right={right}
          total={results.length}
          review={results.length - right}
          onAgain={again}
          backTo={BACK_TO}
        >
          <div className="text-left">
            <p lang="fr" className="m-0 text-small font-medium text-fg-2">
              {selectedVerb} · {selectedTense}
            </p>
            <ul aria-label={t("practice.conjugation.results")} className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
              {results.map((r) => (
                <li key={r.subject} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <span lang="fr" className="text-body text-fg-2">{r.subject}</span>
                  {r.is_correct ? (
                    <span className="text-body font-semibold break-words text-ok">
                      <span className="sr-only">{t("exercise.feedback.right")} </span>
                      <span lang="fr">{r.answer}</span>
                    </span>
                  ) : (
                    <StruckAnswer
                      wrong={r.answer}
                      right={r.correct_answer}
                      wrongLabel={t("exercise.feedback.given")}
                      rightLabel={t("exercise.feedback.expected")}
                      lang="fr"
                      className="m-0 text-body break-words"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        </ExerciseEnd>
      </DrillPage>
    );
  }

  // The setup: a verb and a tense.
  if (!drilling) {
    return (
      <DrillPage>
        <ExerciseCard labelledBy={cardId}>
          <h2 id={cardId} className="m-0 text-h2 text-fg">
            {t("practice.conjugation.setupTitle")}
          </h2>
          <p className="m-0 mx-auto mt-2 max-w-sm text-body text-fg-2">{t("practice.conjugation.setupLine")}</p>
          <div className="mt-8 flex flex-col gap-4 text-left">
            <Field label={t("practice.conjugation.verb")}>
              <Select lang="fr" value={selectedVerb} onChange={(e) => setSelectedVerb(e.target.value)}>
                {verbs.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </Select>
            </Field>
            <Field label={t("practice.conjugation.tense")}>
              <Select lang="fr" value={selectedTense} onChange={(e) => setSelectedTense(e.target.value)}>
                {tenses.map((tense) => (
                  <option key={tense} value={tense}>{tense}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-8">
            <button
              type="button"
              onClick={startDrill}
              disabled={!selectedVerb || !selectedTense}
              className={cx(EXERCISE_ACTION.primary, "disabled:cursor-not-allowed disabled:opacity-50")}
            >
              {t("practice.conjugation.start")}
            </button>
          </div>
        </ExerciseCard>
      </DrillPage>
    );
  }

  // The drill: one pronoun at a time.
  const subject = SUBJECTS[currentSubjectIndex];
  const last = currentSubjectIndex + 1 === SUBJECTS.length;

  return (
    <DrillPage done={results.length} total={SUBJECTS.length}>
      <ExerciseCard labelledBy={cardId}>
        <p className="m-0 text-small font-medium text-fg-2">{t("practice.conjugation.conjugate")}</p>
        <p lang="fr" className="m-0 mt-2 text-h1 break-words text-fg sm:text-display">
          <span id={cardId}>{subject}</span>{" "}
          <span aria-hidden="true" className="text-fg-2">______</span>
        </p>
        <p lang="fr" className="m-0 mt-2 text-small text-fg-2">
          {selectedVerb} · {selectedTense}
        </p>

        {!feedback ? (
          <form onSubmit={handleSubmit} className="mx-auto mt-8 max-w-sm">
            {checkError !== null && (
              <p role="alert" className="m-0 mb-3 text-small text-err">
                {checkError || t("practice.conjugation.checkError")}
              </p>
            )}
            <Input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              aria-label={t("practice.conjugation.answerLabel")}
              placeholder={t("practice.conjugation.placeholder")}
              lang="fr"
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button
              type="submit"
              disabled={!answer.trim()}
              className={cx(EXERCISE_ACTION.primary, "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50")}
            >
              {t("practice.conjugation.check")}
            </button>
          </form>
        ) : (
          <>
            <ExerciseFeedback
              key={currentSubjectIndex}
              correct={feedback.is_correct}
              given={feedback.given}
              expected={feedback.correct_answer}
              why={feedback.explanation}
              lang="fr"
            />
            <div className="mt-6">
              <button type="button" onClick={handleNext} className={EXERCISE_ACTION.primary}>
                {t(last ? "practice.conjugation.seeResults" : "practice.conjugation.next")}
              </button>
            </div>
          </>
        )}
      </ExerciseCard>
    </DrillPage>
  );
}
