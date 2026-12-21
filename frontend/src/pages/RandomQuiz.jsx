import { useEffect, useId, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import client from "../api/client";
import { PageState } from "../components/patterns";
import {
  ExerciseBar,
  ExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * Random quiz (/practice/quiz/random), on the Exercise pattern: asks for a
 * lesson with a quiz and goes to that quiz, replacing this address, so back
 * leads to where the learner came from. With no quiz yet it says so, with
 * the way back to Practice.
 */
export default function RandomQuiz() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lineId = useId();
  const [none, setNone] = useState(false);

  // A reply that comes after the learner left (Leave, Escape) does nothing.
  useEffect(() => {
    let live = true;
    client.get("/practice/quiz/random-lesson/")
      .then((res) => {
        if (live) navigate(`/practice/quiz/${res.data.lesson_id}`, { replace: true });
      })
      .catch(() => {
        if (live) setNone(true);
      });
    return () => {
      live = false;
    };
  }, [navigate]);

  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("practice.quiz.title")} backTo="/practice" />
      <div className={EXERCISE_BODY}>
        {none ? (
          <ExerciseCard labelledBy={lineId}>
            <PageState
              kind="empty"
              on="panel"
              id={lineId}
              message={t("practice.quiz.noneYet")}
              action={
                <Link to="/practice" className={EXERCISE_ACTION.secondary}>
                  {t("common.backToPractice")}
                </Link>
              }
            />
          </ExerciseCard>
        ) : (
          <PageState kind="loading" message={t("practice.quiz.finding")} className="py-16 text-center" />
        )}
      </div>
    </div>
  );
}
