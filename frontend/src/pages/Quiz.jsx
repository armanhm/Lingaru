import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { startQuiz, submitAnswer, completeQuiz } from "../api/practice";
import { completeLesson } from "../api/progress";
import { generateTTS } from "../api/media";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";
import { useCountUp, staggerDelay } from "../hooks/useAnimations";
import { markActivity, clearActivity } from "../hooks/useResumeSession";
import { TriumphHero } from "../components/ui";
import { enhanceQuestions } from "../utils/quizEnhancer";
import MatchPairsQuestion from "../components/quiz/MatchPairsQuestion";
import OddOneOutQuestion from "../components/quiz/OddOneOutQuestion";
import ReorderQuestion from "../components/quiz/ReorderQuestion";
import ErrorDetectQuestion from "../components/quiz/ErrorDetectQuestion";
import ListenChooseQuestion from "../components/quiz/ListenChooseQuestion";
import { ErrorIcon, SuccessIcon } from "../components/icons";

function ProgressBar({ current, total }) {
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  return (
    <div className="w-full bg-surface-200 dark:bg-surface-700 rounded-full h-3 mb-6">
      <div
        className="bg-primary-500 h-3 rounded-full transition-all duration-500 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function MCQQuestion({ question, onAnswer, disabled }) {
  const [selected, setSelected] = useState(null);

  const handleSelect = (option) => {
    if (disabled) return;
    setSelected(option);
    onAnswer(option);
  };

  return (
    <div>
      <p className="text-h3 text-surface-900 dark:text-surface-100 mb-6 leading-snug">
        {question.prompt}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(question.options || []).map((option, i) => {
          const isSelected = selected === option;
          return (
            <button
              key={i}
              onClick={() => handleSelect(option)}
              disabled={disabled}
              className={`group relative overflow-hidden p-4 rounded-2xl border-2 text-left font-medium transition-all duration-150 focus-ring active:scale-[0.98] active:brightness-105 ${
                isSelected
                  ? "border-primary-500 bg-primary-50 dark:bg-primary-900/30 text-primary-800 dark:text-primary-300 shadow-glow-primary"
                  : "border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-700 dark:text-surface-200 hover:border-primary-300 dark:hover:border-primary-700 hover:bg-primary-50/50 dark:hover:bg-primary-900/10 hover:-translate-y-0.5 hover:shadow-card-hover"
              } ${disabled ? "cursor-not-allowed opacity-75" : "cursor-pointer"}`}
            >
              <span className="flex items-center gap-3">
                <span className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-caption font-bold transition-colors ${
                  isSelected
                    ? "bg-primary-500 text-white"
                    : "bg-surface-100 dark:bg-surface-700 text-surface-500 dark:text-surface-400 group-hover:bg-primary-100 dark:group-hover:bg-primary-900/40 group-hover:text-primary-600 dark:group-hover:text-primary-300"
                }`}>
                  {String.fromCharCode(65 + i)}
                </span>
                <span className="flex-1">{option}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TextInputQuestion({ question, onAnswer, disabled }) {
  const [value, setValue] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (disabled || !value.trim()) return;
    onAnswer(value.trim());
  };

  return (
    <form onSubmit={handleSubmit}>
      <p className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">
        {question.prompt}
      </p>
      <p className="text-sm text-surface-500 dark:text-surface-400 mb-6">
        {question.type === "translate"
          ? "Type your translation below"
          : "Fill in the blank"}
      </p>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={disabled}
        placeholder="Type your answer..."
        autoFocus
        className="w-full px-4 py-3 border-2 border-surface-200 rounded-xl text-lg focus:border-primary-500 focus:ring-0 focus:outline-hidden transition-colors disabled:opacity-75 disabled:cursor-not-allowed dark:bg-surface-700 dark:border-surface-600 dark:text-surface-100"
      />
      <button
        type="submit"
        disabled={disabled || !value.trim()}
        className="mt-4 w-full sm:w-auto px-8 py-3 bg-primary-600 text-white font-semibold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Check
      </button>
    </form>
  );
}

function FeedbackBanner({ result, onContinue }) {
  if (!result) return null;

  return (
    <div
      className={`mt-6 p-5 rounded-xl border-2 relative overflow-hidden ${
        result.is_correct
          ? "bg-success-50 dark:bg-success-900/20 border-success-300 dark:border-success-800 animate-fade-in"
          : "bg-danger-50 dark:bg-danger-900/20 border-danger-300 dark:border-danger-800 animate-shake"
      }`}
    >
      <div className={`absolute inset-x-0 top-0 h-1 bg-linear-to-r ${result.is_correct ? "from-success-500 to-info-500" : "from-danger-500 to-accent-500"}`} />
      <div className="flex items-center gap-2.5 mb-2">
        <span className="text-2xl">{result.is_correct ? <SuccessIcon size={18} className="text-success-600 dark:text-success-400" /> : <ErrorIcon size={18} className="text-danger-600 dark:text-danger-400" />}</span>
        <span
          className={`font-extrabold text-h4 ${
            result.is_correct ? "text-success-700 dark:text-success-300" : "text-danger-700 dark:text-danger-300"
          }`}
        >
          {result.is_correct ? "Correct!" : "Not quite"}
        </span>
      </div>
      {!result.is_correct && (
        <p className="text-sm text-danger-700 dark:text-danger-300 mb-1">
          Correct answer: <strong className="font-bold">{result.correct_answer}</strong>
        </p>
      )}
      {result.explanation && (
        <p className="text-sm text-surface-600 dark:text-surface-400 mb-3 leading-relaxed">{result.explanation}</p>
      )}
      <button
        onClick={onContinue}
        className="btn-secondary btn-sm"
      >
        Continue
        <svg className="w-3.5 h-3.5 ml-1" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  );
}

function ReviewList({ answers }) {
  const [open, setOpen] = useState(false);
  if (!answers || answers.length === 0) return null;

  return (
    <div className="w-full max-w-lg">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-sm text-primary-600 hover:text-primary-800 font-medium mb-3 flex items-center gap-1"
      >
        {open ? "▲" : "▼"} {open ? "Hide" : "Show"} answer review
      </button>
      {open && (
        <div className="space-y-2 text-left">
          {answers.map((a, i) => (
            <div
              key={i}
              style={staggerDelay(i, 50)}
              className={`rounded-xl border p-3 animate-fade-in-up ${
                a.is_correct
                  ? "bg-success-50 dark:bg-success-900/20 border-success-200 dark:border-success-800"
                  : "bg-danger-50 dark:bg-danger-900/20 border-danger-200 dark:border-danger-800"
              }`}
            >
              <div className="flex items-start gap-2">
                <span className="text-base mt-0.5">{a.is_correct ? <SuccessIcon size={18} className="text-success-600 dark:text-success-400" /> : <ErrorIcon size={18} className="text-danger-600 dark:text-danger-400" />}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-surface-800 dark:text-surface-200 truncate">
                    {a.prompt}
                  </p>
                  <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                    Your answer: <span className={`font-semibold ${a.is_correct ? "text-success-700 dark:text-success-300" : "text-danger-700 dark:text-danger-300"}`}>{a.user_answer}</span>
                  </p>
                  {!a.is_correct && (
                    <p className="text-xs text-surface-500 dark:text-surface-400">
                      Correct: <span className="text-success-700 dark:text-success-300 font-semibold">{a.correct_answer}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ScoreSummary({ result, lessonId, answers }) {
  const pct =
    result.total_questions > 0
      ? Math.round((result.score / result.total_questions) * 100)
      : 0;

  const { headline, subline, tone, celebrate } =
    pct === 100 ? { headline: "Perfect!",       subline: "Flawless run. That's exam-level work.",   tone: "celebratory", celebrate: true  } :
    pct >= 80   ? { headline: "Great job!",     subline: "Strong performance, nearly there.",      tone: "celebratory", celebrate: true  } :
    pct >= 60   ? { headline: "Good effort!",   subline: "You're building real momentum.",           tone: "neutral",     celebrate: false } :
                  { headline: "Keep practicing",subline: "Every mistake is a step forward.",         tone: "retry",       celebrate: false };

  return (
    <>
      <TriumphHero
        headline={headline}
        subline={`${subline} · ${result.lesson_title}`}
        tone={tone}
        celebrate={celebrate}
        stats={[
          { value: `${result.score}/${result.total_questions}`, label: "correct", color: "text-primary-600 dark:text-primary-400" },
          { value: `${pct}%`, label: "score", color: pct >= 80 ? "text-success-600 dark:text-success-400" : pct >= 60 ? "text-primary-600 dark:text-primary-400" : "text-warn-600 dark:text-warn-400" },
          ...(result.xp_earned ? [{ value: `+${result.xp_earned}`, label: "XP earned", color: "text-accent-600 dark:text-accent-400" }] : []),
        ]}
        extra={
          <div className="mt-5">
            <div className="w-full bg-surface-100 dark:bg-surface-800 rounded-full h-2 overflow-hidden">
              <div
                className="h-2 rounded-full bg-linear-to-r from-primary-500 via-accent-500 to-success-500 transition-all duration-1000"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        }
        actions={
          <>
            <Link to={`/lesson/${lessonId}`} className="btn-secondary btn-md">
              Back to lesson
            </Link>
            {result.next_lesson && (
              <Link to={`/lesson/${result.next_lesson.id}`} className="btn-success btn-md">
                Next lesson →
              </Link>
            )}
            <Link to={`/practice/quiz/${lessonId}`} reloadDocument className="btn-primary btn-md">
              Try again
            </Link>
          </>
        }
      />
      <div className="max-w-xl mx-auto px-4">
        <ReviewList answers={answers} />
      </div>
    </>
  );
}

export default function Quiz() {
  const { lessonId } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [summary, setSummary] = useState(null);
  const [answers, setAnswers] = useState([]);

  useEffect(() => {
    markActivity(`Quiz in progress`, `/practice/quiz/${lessonId}`);
    startQuiz(lessonId)
      .then((res) => {
        setSessionId(res.data.session_id);
        // The enhancer's heuristics scan prompts for FR words in quotes
        // and assume `correct_answer` is the English translation. For EN
        // target learners those assumptions are wrong, so the enhanced
        // match-pairs / odd-one-out questions render gibberish. Skip
        // enhancement entirely for EN; ship clean MCQs only.
        const isEn = user?.target_language === "en";
        setQuestions(isEn ? res.data.questions : enhanceQuestions(res.data.questions));
      })
      .catch((err) => {
        setError(
          err.response?.data?.detail ||
            err.response?.data?.lesson_id?.[0] ||
            "Failed to start quiz."
        );
      })
      .finally(() => setLoading(false));
  }, [lessonId, user?.target_language]);

  const handleAnswer = useCallback(
    async (answer) => {
      if (!sessionId || feedback) return;
      const question = questions[currentIndex];

      // Enhanced question types are handled client-side (no backend question ID)
      const isEnhanced = ["match_pairs", "odd_one_out", "reorder", "error_detect", "listen_choose"].includes(question.type);

      // Feedback pause, let user see selected state before verdict lands
      const FEEDBACK_DELAY = 350;

      if (isEnhanced) {
        const is_correct = typeof answer === "boolean" ? answer : answer === question.correct_answer;
        setAnsweredCount((prev) => prev + 1);
        setAnswers((prev) => [
          ...prev,
          {
            prompt: question.prompt || question.type.replace(/_/g, " "),
            user_answer: typeof answer === "string" ? answer : (is_correct ? "Correct" : "Wrong"),
            correct_answer: question.correct_answer,
            is_correct,
          },
        ]);
        setTimeout(() => {
          setFeedback({ is_correct, correct_answer: question.correct_answer, explanation: "" });
        }, FEEDBACK_DELAY);
        return;
      }

      try {
        const res = await submitAnswer(sessionId, question.id, answer);
        setAnsweredCount((prev) => prev + 1);
        setAnswers((prev) => [
          ...prev,
          {
            prompt: question.prompt,
            user_answer: answer,
            correct_answer: res.data.correct_answer,
            is_correct: res.data.is_correct,
          },
        ]);
        setTimeout(() => setFeedback(res.data), FEEDBACK_DELAY);
      } catch (err) {
        setError(err.response?.data?.detail || "Failed to submit answer.");
      }
    },
    [sessionId, questions, currentIndex, feedback]
  );

  const handleContinue = useCallback(async () => {
    setFeedback(null);
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      try {
        const res = await completeQuiz(sessionId);
        const quizData = res.data;
        const score = quizData.score;
        const total = quizData.total_questions;

        // Mark lesson as complete and get next lesson info
        let nextLesson = null;
        try {
          const completionRes = await completeLesson(lessonId, score, total);
          nextLesson = completionRes.data.next_lesson;
          const xp = completionRes.data.xp_earned;
          if (xp > 0) {
            showToast(`Lesson completed! +${xp} XP`, "success");
          }
        } catch {
          // Non-fatal: quiz result still shows
        }

        setSummary({ ...quizData, next_lesson: nextLesson });
        clearActivity();
        const xp = quizData.xp_earned;
        if (xp) showToast(`Quiz completed! +${xp} XP`, "success");
      } catch (err) {
        setError(err.response?.data?.detail || "Failed to complete quiz.");
      }
    }
  }, [currentIndex, questions.length, sessionId, lessonId]);

  // Enter/Space to continue after feedback
  useEffect(() => {
    if (!feedback) return;
    const handler = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleContinue();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [feedback, handleContinue]);

  if (loading) {
    return (
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-600" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4">
        <div className="card border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-700/20 p-6 text-danger-600 dark:text-danger-400">
          {error}
        </div>
        <Link
          to={`/lesson/${lessonId}`}
          className="mt-4 inline-block text-sm text-primary-600 hover:text-primary-800"
        >
          &larr; Back to Lesson
        </Link>
      </div>
    );
  }

  if (summary) {
    return (
      <div className="max-w-2xl mx-auto py-8 px-4">
        <ScoreSummary result={summary} lessonId={lessonId} answers={answers} />
      </div>
    );
  }

  const question = questions[currentIndex];

  return (
    <div className="max-w-2xl mx-auto py-8 px-4">
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={() => navigate(`/lesson/${lessonId}`)}
          className="text-surface-400 dark:text-surface-500 hover:text-surface-600 dark:hover:text-surface-400 transition-colors"
          aria-label="Close quiz"
        >
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
        <span className="text-sm text-surface-500 dark:text-surface-400">
          {currentIndex + 1} / {questions.length}
        </span>
      </div>

      <ProgressBar current={answeredCount} total={questions.length} />

      <div className="min-h-[300px] animate-fade-in" key={currentIndex}>
        {question.type === "mcq" ? (
          <MCQQuestion key={question.id} question={question} onAnswer={handleAnswer} disabled={!!feedback} />
        ) : question.type === "match_pairs" ? (
          <MatchPairsQuestion key={question.id} pairs={question.pairs} onAnswer={handleAnswer} disabled={!!feedback} />
        ) : question.type === "odd_one_out" ? (
          <OddOneOutQuestion key={question.id} words={question.words} category={question.category} onAnswer={handleAnswer} disabled={!!feedback} />
        ) : question.type === "reorder" ? (
          <ReorderQuestion key={question.id} words={question.words} correctSentence={question.correctSentence} onAnswer={(result) => handleAnswer(result != null)} disabled={!!feedback} />
        ) : question.type === "error_detect" ? (
          <ErrorDetectQuestion key={question.id} words={question.words} correctWord={question.correctWord} onAnswer={handleAnswer} disabled={!!feedback} />
        ) : question.type === "listen_choose" ? (
          <ListenChooseQuestion key={question.id} word={question.word} options={question.options} correctAnswer={question.correct_answer} onAnswer={handleAnswer} disabled={!!feedback} generateTTS={generateTTS} />
        ) : (
          <TextInputQuestion key={question.id} question={question} onAnswer={handleAnswer} disabled={!!feedback} />
        )}

        <FeedbackBanner result={feedback} onContinue={handleContinue} />
      </div>
    </div>
  );
}
