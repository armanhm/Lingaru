import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { startQuiz, submitAnswer, completeQuiz } from "../api/practice";
import { completeLesson } from "../api/progress";
import { generateTTS } from "../api/media";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";
import { markActivity, clearActivity } from "../hooks/useResumeSession";
import { frenchSpaces } from "../lib/text";
import { enhanceQuestions } from "../utils/quizEnhancer";
import { Field, Input, cx } from "../components/ui";
import { PageState, Expandable } from "../components/patterns";
import { StruckAnswer } from "../components/patterns/StruckAnswer";
import {
  AnswerButtons,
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
import MatchPairsQuestion from "../components/quiz/MatchPairsQuestion";
import OddOneOutQuestion from "../components/quiz/OddOneOutQuestion";
import ReorderQuestion from "../components/quiz/ReorderQuestion";
import ErrorDetectQuestion from "../components/quiz/ErrorDetectQuestion";
import ListenChooseQuestion from "../components/quiz/ListenChooseQuestion";
import { serverText } from "../lib/serverText";

/*
 * A lesson's quiz (/practice/quiz/:lessonId), on the Exercise pattern: one
 * question at a time. A choice question is answered with the answer buttons
 * under the card (keys 1 to 4), a translate or fill-in question in a field in
 * the card; each answer is checked by the server. For a learner of French
 * the browser adds a few questions of its own (quizEnhancer: pairs, the odd
 * word, a sentence to build, a mistake to spot, a word to hear), scored here
 * with no request. The quiz of a French note (the server names the note) is
 * all in French, so it is asked as sent and marked as French. The end shows the score, every answer on demand, the next
 * lesson and Again, which starts a new quiz in place.
 */

// The questions the browser made and scores itself.
const ENHANCED = new Set(["match_pairs", "odd_one_out", "reorder", "error_detect", "listen_choose"]);
// The name of each of them, which also names its card.
const ENHANCED_TITLE = {
  match_pairs: "practice.quiz.matchPairs.title",
  odd_one_out: "practice.quiz.oddOneOut.title",
  reorder: "practice.quiz.reorder.title",
  error_detect: "practice.quiz.errorDetect.title",
  listen_choose: "practice.quiz.listenChoose.title",
};
// The pause between an answer and its verdict, so the learner sees what they
// chose before the result lands.
const FEEDBACK_DELAY = 350;

const isTextQuestion = (question) => question.type !== "mcq" && !ENHANCED.has(question.type);

/*
 * Each round is one mount of QuizRound. "Again" at the end, and Retry when
 * the quiz could not start, begin the next with a new key: a fresh round asks
 * for a new quiz, and its card takes focus once it shows.
 */
export default function Quiz() {
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((r) => r + 1), []);
  return <QuizRound key={round} onAgain={again} again={round > 0} />;
}

function QuizPage({ done = 0, total = 0, backTo, children }) {
  const { t } = useTranslation();
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("practice.quiz.title")} done={done} total={total} backTo={backTo} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

function QuizRound({ onAgain, again }) {
  const { t } = useTranslation();
  const { lessonId } = useParams();
  const { showToast } = useToast();
  const { user } = useAuth();
  const isEn = user?.target_language === "en";
  const backTo = `/lesson/${lessonId}`;
  const cardId = useId();

  const [loading, setLoading] = useState(true);
  const [startError, setStartError] = useState(null);   // the server's detail, or "" for our own line
  const [sessionId, setSessionId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [lang, setLang] = useState(undefined);           // of the questions and answers, when it is one language
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");                  // a text question's field
  const [locked, setLocked] = useState(false);           // answered: the answer is on its way or shown
  const [sending, setSending] = useState(false);         // the server is checking the answer
  const [answerError, setAnswerError] = useState(null);  // as startError, for an answer that could not be sent
  const [feedback, setFeedback] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState(null);
  const [summary, setSummary] = useState(null);

  // One answer per question: a second press before the first is shown is
  // ignored, so a double press sends and records one answer.
  const answeringRef = useRef(false);
  // False once the round is gone: an answer or a result that comes back
  // after that is dropped. The verdict's timer is cleared with it.
  const aliveRef = useRef(true);
  const timerRef = useRef(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  // Asks the card to take focus after the next render: after an answer, a
  // Continue, the end, a Retry or a new round, each of which removes the
  // control that had focus. A new text question's field takes focus itself
  // (autoFocus) instead.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  useEffect(() => {
    let cancelled = false;
    markActivity("Quiz in progress", `/practice/quiz/${lessonId}`);
    startQuiz(lessonId)
      .then((res) => {
        if (cancelled) return;
        // The enhancer assumes French prompts with English answers, so a
        // learner of English gets the questions as the server sent them, and
        // so does the quiz of a French note, whose answers are French.
        const fromFrenchNote = !isEn && res.data.note_id != null;
        const loaded = isEn || fromFrenchNote ? res.data.questions : enhanceQuestions(res.data.questions);
        setLang(fromFrenchNote ? "fr" : undefined);
        setSessionId(res.data.session_id);
        setQuestions(loaded ?? []);
        setLoading(false);
        // A round begun by Again or Retry: the button that had focus is gone.
        if (again && !(loaded?.[0] && isTextQuestion(loaded[0]))) focusCard();
      })
      .catch((err) => {
        if (cancelled) return;
        setStartError(err.response?.data?.detail || err.response?.data?.lesson_id?.[0] || "");
        setLoading(false);
        if (again) focusCard();
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, isEn, again, focusCard]);

  // Shows the verdict a moment after the answer, with the card in focus.
  const reveal = useCallback(
    (record) => {
      timerRef.current = setTimeout(() => {
        if (!aliveRef.current) return;
        setFeedback(record);
        focusCard();
      }, FEEDBACK_DELAY);
    },
    [focusCard],
  );

  // `picked` is the word an enhanced question's learner chose (the odd word,
  // the wrong word, the word heard), shown struck through when it is wrong.
  const handleAnswer = useCallback(
    async (answer, picked) => {
      if (!sessionId || answeringRef.current) return;
      answeringRef.current = true;
      const question = questions[index];
      setLocked(true);
      setAnswerError(null);

      if (ENHANCED.has(question.type)) {
        // Scored here: these questions have no id on the server.
        const correct = typeof answer === "boolean" ? answer : answer === question.correct_answer;
        const given =
          typeof answer === "string"
            ? answer
            : correct
              ? null
              : (picked ??
                t(question.type === "reorder" ? "practice.quiz.wrongOrder" : "practice.quiz.wrongPick"));
        const expected =
          question.type === "match_pairs" ? t("practice.quiz.allMatched") : question.correct_answer;
        const record = {
          id: question.id,
          prompt: question.prompt || t(ENHANCED_TITLE[question.type]),
          given,
          expected,
          why: "",
          correct,
        };
        setAnswers((prev) => [...prev, record]);
        reveal(record);
        return;
      }

      setSending(true);
      try {
        const res = await submitAnswer(sessionId, question.id, answer);
        if (!aliveRef.current) return;
        const record = {
          id: question.id,
          prompt: question.prompt,
          given: answer,
          expected: res.data.correct_answer,
          why: res.data.explanation,
          correct: res.data.is_correct,
        };
        setAnswers((prev) => [...prev, record]);
        reveal(record);
      } catch (err) {
        if (!aliveRef.current) return;
        // Nothing is recorded: the learner answers again.
        answeringRef.current = false;
        setLocked(false);
        setAnswerError(err.response?.data?.detail || "");
        // The choice buttons were held; a text answer keeps its field.
        if (!isTextQuestion(question)) focusCard();
      } finally {
        if (aliveRef.current) setSending(false);
      }
    },
    [sessionId, questions, index, reveal, focusCard, t],
  );

  const submitText = (e) => {
    e.preventDefault();
    const given = text.trim();
    if (given) handleAnswer(given);
  };

  // The end of the quiz: the server adds up the score, then the lesson is
  // marked done (a failure there still shows the result).
  const complete = useCallback(async () => {
    setCompleteError(null);
    setCompleting(true);
    try {
      const res = await completeQuiz(sessionId);
      const quiz = res.data;
      let nextLesson = null;
      try {
        const lesson = await completeLesson(lessonId, quiz.score, quiz.total_questions);
        nextLesson = lesson.data.next_lesson ?? null;
        if (lesson.data.xp_earned > 0) {
          showToast(t("practice.quiz.lessonXp", { xp: lesson.data.xp_earned }), "success");
        }
      } catch {
        // Not fatal: the quiz's result still shows.
      }
      if (!aliveRef.current) return;
      setSummary({ ...quiz, next_lesson: nextLesson });
      setCompleting(false);
      clearActivity();
      if (quiz.xp_earned) showToast(t("practice.quiz.quizXp", { xp: quiz.xp_earned }), "success");
      focusCard();
    } catch (err) {
      if (!aliveRef.current) return;
      setCompleteError(err.response?.data?.detail || "");
      setCompleting(false);
      focusCard();
    }
  }, [sessionId, lessonId, showToast, focusCard, t]);

  const handleContinue = useCallback(() => {
    if (!feedback) return;
    setFeedback(null);
    setText("");
    setLocked(false);
    answeringRef.current = false;
    const next = questions[index + 1];
    if (next) {
      setIndex(index + 1);
      if (!isTextQuestion(next)) focusCard();
    } else {
      complete();
    }
  }, [feedback, questions, index, complete, focusCard]);

  // While the verdict shows, Enter or Space goes on (Escape is the bar's,
  // the digits the answer buttons').
  const keys = useMemo(() => {
    if (!feedback) return {};
    const next = (e) => {
      e.preventDefault();
      handleContinue();
    };
    return { Enter: next, " ": next };
  }, [feedback, handleContinue]);
  useExerciseKeys({ bindings: keys });

  if (loading) {
    return (
      <QuizPage backTo={backTo}>
        <PageState kind="loading" className="py-16 text-center" />
      </QuizPage>
    );
  }

  if (startError !== null) {
    return (
      <QuizPage backTo={backTo}>
        <ExerciseCard labelledBy={cardId}>
          <PageState
            kind="error"
            on="panel"
            id={cardId}
            message={serverText(startError) || t("practice.quiz.startError")}
            onRetry={onAgain}
          />
        </ExerciseCard>
      </QuizPage>
    );
  }

  if (questions.length === 0) {
    return (
      <QuizPage backTo={backTo}>
        <ExerciseCard labelledBy={cardId}>
          <PageState
            kind="empty"
            on="panel"
            id={cardId}
            message={t("practice.quiz.noQuestions")}
            action={
              <Link to={backTo} className={EXERCISE_ACTION.secondary}>
                {t("practice.quiz.backToLesson")}
              </Link>
            }
          />
        </ExerciseCard>
      </QuizPage>
    );
  }

  const total = questions.length;

  // The end: the score, the lesson, every answer on demand.
  if (summary) {
    const right = summary.score;
    const count = summary.total_questions;
    return (
      <QuizPage done={answers.length} total={total} backTo={backTo}>
        <ExerciseEnd
          right={right}
          total={count}
          review={count - right}
          onAgain={onAgain}
          backTo={backTo}
          backLabel={t("practice.quiz.backToLesson")}
          action={
            summary.next_lesson && (
              <Link to={`/lesson/${summary.next_lesson.id}`} className={EXERCISE_ACTION.secondary}>
                {t("practice.quiz.nextLesson")}
              </Link>
            )
          }
        >
          {summary.lesson_title && (
            <p lang={lang} className="m-0 text-small font-medium break-words text-fg-2">{frenchSpaces(summary.lesson_title, lang)}</p>
          )}
          {answers.length > 0 && (
            <Expandable
              items={answers}
              limit={0}
              moreLabel={t("practice.quiz.showAnswers")}
              className="mt-2"
              listProps={{ "aria-label": t("practice.quiz.answers"), className: "m-0 list-none p-0" }}
              renderItem={(a, { hidden }) => <AnswerLine key={a.id} answer={a} lang={lang} hidden={hidden} />}
            />
          )}
        </ExerciseEnd>
      </QuizPage>
    );
  }

  if (completing || completeError !== null) {
    return (
      <QuizPage done={answers.length} total={total} backTo={backTo}>
        <ExerciseCard labelledBy={cardId}>
          {completing ? (
            <PageState kind="loading" on="panel" id={cardId} message={t("practice.quiz.finishing")} />
          ) : (
            <PageState
              kind="error"
              on="panel"
              id={cardId}
              message={serverText(completeError) || t("practice.quiz.completeError")}
              onRetry={complete}
            />
          )}
        </ExerciseCard>
      </QuizPage>
    );
  }

  const question = questions[index];
  const enhanced = ENHANCED.has(question.type);
  const answerLine = answerError !== null && (
    <p role="alert" className="m-0 mt-6 text-small text-err">
      {serverText(answerError) || t("practice.quiz.answerError")}
    </p>
  );
  const sendingLine = sending && (
    <p role="status" className="m-0 mt-6 text-small text-fg-2">
      {t("practice.quiz.checking")}
    </p>
  );

  return (
    <QuizPage done={answers.length} total={total} backTo={backTo}>
      <ExerciseCard
        labelledBy={enhanced ? undefined : cardId}
        aria-label={enhanced ? t(ENHANCED_TITLE[question.type]) : undefined}
      >
        {!enhanced && (
          <h2 id={cardId} lang={lang} className="m-0 text-h3 break-words text-fg">
            {frenchSpaces(question.prompt, lang)}
          </h2>
        )}

        {question.type === "match_pairs" ? (
          <MatchPairsQuestion key={question.id} pairs={question.pairs} onAnswer={handleAnswer} disabled={locked} />
        ) : question.type === "odd_one_out" ? (
          <OddOneOutQuestion
            key={question.id}
            words={question.words}
            category={question.category}
            onAnswer={handleAnswer}
            disabled={locked}
          />
        ) : question.type === "reorder" ? (
          <ReorderQuestion
            key={question.id}
            words={question.words}
            correctSentence={question.correctSentence}
            onAnswer={(result) => handleAnswer(result != null)}
            disabled={locked}
          />
        ) : question.type === "error_detect" ? (
          <ErrorDetectQuestion
            key={question.id}
            words={question.words}
            correctWord={question.correctWord}
            onAnswer={handleAnswer}
            disabled={locked}
          />
        ) : question.type === "listen_choose" ? (
          <ListenChooseQuestion
            key={question.id}
            word={question.word}
            options={question.options}
            correctAnswer={question.correct_answer}
            onAnswer={handleAnswer}
            disabled={locked}
            generateTTS={generateTTS}
          />
        ) : question.type === "mcq" ? (
          !feedback && (
            <>
              {answerLine}
              {sendingLine}
            </>
          )
        ) : (
          !feedback && (
            <form key={question.id} onSubmit={submitText} className="mx-auto mt-8 max-w-sm">
              {answerError !== null && (
                <p role="alert" className="m-0 mb-3 text-small text-err">
                  {serverText(answerError) || t("practice.quiz.answerError")}
                </p>
              )}
              <div className="text-left">
                <Field
                  label={t(question.type === "translate" ? "practice.quiz.translateLabel" : "practice.quiz.fillLabel")}
                >
                  <Input
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setAnswerError(null);
                    }}
                    placeholder={t("practice.quiz.placeholder")}
                    autoFocus
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </Field>
              </div>
              {/* While it checks, Check stays focusable (aria-disabled, and
                  handleAnswer takes one answer at a time), so a failed check
                  leaves focus on it; an empty field cannot be checked. */}
              <button
                type="submit"
                disabled={!text.trim()}
                aria-disabled={locked || undefined}
                className={cx(
                  EXERCISE_ACTION.primary,
                  "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
                )}
              >
                {t("practice.quiz.check")}
              </button>
              {sending && (
                <p role="status" className="m-0 mt-3 text-small text-fg-2">
                  {t("practice.quiz.checking")}
                </p>
              )}
            </form>
          )
        )}

        {feedback && (
          <>
            <ExerciseFeedback
              key={question.id}
              correct={feedback.correct}
              given={frenchSpaces(feedback.given, lang)}
              expected={frenchSpaces(feedback.expected, lang)}
              why={frenchSpaces(feedback.why, lang)}
              lang={lang}
              whyLang={lang}
            />
            <div className="mt-6">
              <button type="button" onClick={handleContinue} className={EXERCISE_ACTION.primary}>
                {t("practice.quiz.continue")}
              </button>
            </div>
          </>
        )}
      </ExerciseCard>

      {question.type === "mcq" && (
        // Held to the card's width, so a long option wraps instead of
        // stretching the row past it.
        <div className="mx-auto w-full max-w-xl">
          <AnswerButtons
            label={t("practice.quiz.choices")}
            disabled={locked}
            options={(question.options ?? []).map((option, i) => ({
              key: `${i}-${option}`,
              label: frenchSpaces(option, lang),
              lang,
              tone: "neutral",
              onChoose: () => handleAnswer(option),
            }))}
          />
        </div>
      )}
    </QuizPage>
  );
}

// One answer at the end: right in the success colour, or struck through with
// the right one beside it.
function AnswerLine({ answer, lang, hidden }) {
  const { t } = useTranslation();
  return (
    <li hidden={hidden} className="border-t border-(--glass-edge) py-3 first:border-t-0">
      <div className="text-left">
        <p lang={lang} className="m-0 text-small break-words text-fg-2">{frenchSpaces(answer.prompt, lang)}</p>
        {answer.correct ? (
          <p className="m-0 mt-1 text-body font-semibold break-words">
            <span className="sr-only">{t("exercise.feedback.right")} </span>
            <span lang={lang} className="text-ok">{frenchSpaces(answer.given ?? answer.expected, lang)}</span>
          </p>
        ) : (
          <StruckAnswer
            wrong={frenchSpaces(answer.given, lang)}
            right={frenchSpaces(answer.expected, lang)}
            wrongLabel={t("exercise.feedback.given")}
            rightLabel={t("exercise.feedback.expected")}
            lang={lang}
            className="m-0 mt-1 text-body break-words"
          />
        )}
      </div>
    </li>
  );
}
