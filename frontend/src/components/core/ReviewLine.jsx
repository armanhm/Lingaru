import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getReviewSummary } from "../../api/core";
import { SKY_LINK, useStartReview } from "../../hooks/useStartReview";
import { nothingDueText } from "../../lib/nextReview";
import { cx } from "../ui";

/*
 * Today's review line, under the date: "8 items due for review · Start",
 * "Continue review" for today's unfinished one, or "Nothing due. Next review
 * tomorrow · Practise your weakest points anyway". Hidden while it loads, when
 * it cannot load, and when nothing is due and nothing is practised. It rises
 * in a moment after the header. Starting opens the review page; a 409
 * (nothing to review after all) is said in the line. It sits straight on
 * the sky, so it is written in the on-sky roles: fg and link-sky.
 */
export default function ReviewLine({ className }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [summary, setSummary] = useState(null);
  const { start, pending, message } = useStartReview();

  useEffect(() => {
    let live = true;
    getReviewSummary()
      .then((res) => {
        if (live) setSummary(res.data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!summary) return null;
  const { due = 0, next_due_at: nextDueAt, has_practised: hasPractised, open_review_id: openId } = summary;
  if (!due && !openId && !hasPractised) return null;

  let text = due > 0 ? t("review.due", { count: due }) : null;
  let label;
  let onClick;
  if (openId) {
    label = t("review.continue");
    onClick = () => navigate(`/today/review?id=${openId}`);
  } else if (due > 0) {
    label = t("review.start");
    onClick = () => start("due");
  } else {
    text = nothingDueText(t, i18n.resolvedLanguage || i18n.language, nextDueAt);
    label = t("review.weakest");
    onClick = () => start("weakest");
  }

  return (
    <div
      className={cx("motion-rise flex flex-wrap items-center gap-x-2 text-small text-fg", className)}
      style={{ "--motion-delay": "120ms" }}
    >
      {text && (
        <>
          <span>{text}</span>{" "}
          <span aria-hidden="true">·</span>{" "}
        </>
      )}
      <button type="button" className={SKY_LINK} aria-disabled={pending || undefined} onClick={onClick}>
        {label}
      </button>
      {/* Mounted from the start, so a message is announced when it is filled. */}
      <span role="status" className="basis-full text-fg">{message ? t(message) : ""}</span>
    </div>
  );
}
