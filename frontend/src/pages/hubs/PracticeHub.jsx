import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getReviewSummary } from "../../api/core";
import { HubPage } from "../../components/shell/HubPage";
import { useAuth } from "../../contexts/AuthContext";
import { useStartReview } from "../../hooks/useStartReview";

/**
 * The Practice place: what it holds, as glass tiles. For a learner of French
 * one of them is always the review of the practice points: the one left open,
 * the points due with their count, or the weakest ones when nothing is due. A
 * learner who has not practised yet is told what will come there instead.
 * Until the count is known, or when it cannot be, the tile still starts a
 * review; when there is none to start, its line says so.
 */
export default function PracticeHub() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { start, message } = useStartReview();
  const [review, setReview] = useState(null);
  const french = (user?.target_language || "fr") === "fr";

  useEffect(() => {
    if (!french) return undefined;
    let live = true;
    getReviewSummary()
      .then(({ data }) => live && setReview(data))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [french]);

  const openId = review?.open_review_id;
  const due = review?.due ?? 0;
  const weakest = Boolean(review?.has_practised) && !openId && due === 0;
  const isNew = review?.has_practised === false && due === 0;
  const words = openId
    ? { label: t("shell.review.continue"), line: t("shell.review.line") }
    : weakest
      ? { label: t("today.extra.weakest"), line: t("shell.review.weakestLine") }
      : {
          label: t("shell.review.due"),
          line: due > 0 ? t("shell.review.count", { count: due }) : t(`shell.review.${isNew ? "newLine" : "line"}`),
        };

  return (
    <>
      <HubPage
        place="practice"
        actions={{ review: () => (openId ? navigate(`/today/review?id=${openId}`) : start(weakest ? "weakest" : "due")) }}
        words={{ review: message ? { ...words, line: t(message) } : words }}
      />
      <p role="status" className="sr-only">{message ? t(message) : ""}</p>
    </>
  );
}
