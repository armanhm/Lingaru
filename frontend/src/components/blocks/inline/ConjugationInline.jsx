import { useState, useEffect, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useAuth } from "../../../contexts/AuthContext";
import { getConjugationVerbs, checkConjugation } from "../../../api/progress";
import { beforeTense, formsToAsk, writtenForm } from "../../../lib/conjugation";
import InlineRoundWidget from "../InlineRoundWidget";

/**
 * Inline conjugation drill: one verb / tense / subject, type the form,
 * grade. Picks one of the forms the server has a question for. Full page
 * loops through a verb's pronouns and computes a session score; inline gives
 * a single round only.
 */

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export default function ConjugationInline() {
  const { user } = useAuth();
  const { t } = useTranslation();

  const [forms, setForms] = useState({});   // { verb: { tense: [pronouns] } }
  // The names to show for the server's keys, where they differ.
  const [labels, setLabels] = useState({});  // { etre: "être" }
  const [tenseLabels, setTenseLabels] = useState({});  // { passe_compose: "passé composé" }
  const [verb, setVerb] = useState(null);
  const [tense, setTense] = useState(null);
  const [subject, setSubject] = useState(null);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  // A fresh round out of the given forms.
  const pickRound = useCallback((from) => {
    const verbs = Object.keys(from);
    if (!verbs.length) return;
    const nextVerb = pickRandom(verbs);
    const nextTense = pickRandom(Object.keys(from[nextVerb]));
    setVerb(nextVerb);
    setTense(nextTense);
    setSubject(pickRandom(from[nextVerb][nextTense]));
    setAnswer("");
    setFeedback(null);
    setCheckFailed(false);
  }, []);

  // Load the metadata once; the first round comes with it
  useEffect(() => {
    let alive = true;
    getConjugationVerbs()
      .then((res) => {
        if (!alive) return;
        const loaded = formsToAsk(res.data);
        setForms(loaded);
        setLabels(res.data.labels ?? {});
        setTenseLabels(res.data.tense_labels ?? {});
        pickRound(loaded);
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [pickRound]);

  const newRound = () => pickRound(forms);
  const verbName = labels[verb] ?? verb;
  const tenseName = tenseLabels[tense] ?? tense;

  // EN target users see "coming soon" -- the API would return 400 anyway.
  if (user?.target_language === "en") {
    return (
      <InlineRoundWidget
        title={t("practice.conjugation.title")}
        empty
        emptyMessage={t("common.comingSoonForEnglish")}
        emptyHint={t("common.askAssistantInstead")}
      />
    );
  }

  const submit = async () => {
    if (!answer.trim() || feedback || submitting) return;
    setSubmitting(true);
    setCheckFailed(false);
    try {
      const res = await checkConjugation(verb, tense, subject, answer.trim());
      setFeedback(res.data);
    } catch {
      // Not an answer: it stays in its field, to check again or to leave.
      setCheckFailed(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <InlineRoundWidget
      title={t("practice.conjugation.title")}
      loading={loading}
      empty={!verb && !loading}
      emptyMessage={t(failed ? "practice.conjugation.loadError" : "chat.rounds.conjugation.empty")}
      emptyHint={failed ? undefined : t("chat.rounds.conjugation.emptyHint")}
      emptyCtaTo={failed ? undefined : "/practice/conjugation"}
      emptyCtaLabel={failed ? undefined : t("chat.rounds.conjugation.open")}
      score={feedback ? { correct: feedback.is_correct ? 1 : 0, total: 1 } : null}
      onAgain={feedback || checkFailed ? newRound : null}
      againLabel={checkFailed ? t("chat.rounds.conjugation.other") : undefined}
      fullSessionTo="/practice/conjugation"
    >
      {verb && tense && subject && (
        <div className="space-y-3">
          <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-surface-500 dark:text-surface-400 text-center">
            {t("chat.rounds.conjugation.prompt")}
          </p>
          <p lang="fr" className="text-center text-[15px] text-surface-900 dark:text-surface-50">
            <span className="font-bold">{verbName}</span>
            <span className="text-surface-500 dark:text-surface-400"> {beforeTense(tenseName)}</span>
            <span className="font-bold">{tenseName}</span>
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <span lang="fr" className="px-3 py-1.5 rounded-lg bg-surface-100 dark:bg-surface-800 text-[16px] font-bold text-surface-900 dark:text-surface-50">
              {subject}
            </span>
            <input
              type="text"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              disabled={!!feedback}
              placeholder="…"
              aria-label={`${verbName}, ${tenseName}, ${subject}`}
              className={`px-3 py-1.5 rounded-lg border-2 text-[16px] font-semibold text-center w-40 outline-hidden transition-all ${
                feedback?.is_correct
                  ? "border-success-500 bg-success-50 dark:bg-success-900/30 text-success-700 dark:text-success-300"
                  : feedback
                  ? "border-danger-500 bg-danger-50 dark:bg-danger-900/30 text-danger-700 dark:text-danger-300"
                  : "border-(--mode-accent) bg-white dark:bg-surface-800 focus:ring-2 focus:ring-(--mode-accent)/30"
              }`}
            />
          </div>
          {checkFailed && (
            <p role="alert" className="text-center text-[12px] text-danger-700 dark:text-danger-300">
              {t("practice.conjugation.checkError")}
            </p>
          )}
          {!feedback ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={submit}
                disabled={!answer.trim() || submitting}
                className="px-4 py-1.5 rounded-lg text-[12px] font-bold mode-grad-bg text-white shadow-xs active:scale-95 transition-all disabled:opacity-40 focus-ring"
              >
                {submitting ? t("practice.quiz.checking") : t("practice.conjugation.check")}
              </button>
            </div>
          ) : (
            <div className="space-y-1 text-center">
              <p className={`text-[12px] font-semibold ${feedback.is_correct ? "text-success-700 dark:text-success-300" : "text-danger-700 dark:text-danger-300"}`}>
                {feedback.is_correct ? t("chat.rounds.right") : (
                  <Trans
                    i18nKey="chat.rounds.conjugation.rightForm"
                    values={{ form: writtenForm(subject, feedback.correct_answer) }}
                    components={{ fr: <span lang="fr" /> }}
                  />
                )}
              </p>
              {feedback.explanation && (
                <p className="text-[11px] text-surface-500 dark:text-surface-400">
                  {feedback.explanation}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
