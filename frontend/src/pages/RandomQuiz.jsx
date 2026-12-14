import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import client from "../api/client";

export default function RandomQuiz() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  useEffect(() => {
    client.get("/practice/quiz/random-lesson/")
      .then((res) => {
        navigate(`/practice/quiz/${res.data.lesson_id}`, { replace: true });
      })
      .catch(() => setError("No quizzes available yet. Add content first."));
  }, [navigate]);

  if (error) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center space-y-4">
        <p className="text-surface-600 dark:text-surface-400">{error}</p>
        <Link to="/practice" className="btn-primary btn-md inline-block">{t("common.backToPractice")}</Link>
      </div>
    );
  }

  return (
    <div className="flex justify-center items-center py-20">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-600" />
    </div>
  );
}
