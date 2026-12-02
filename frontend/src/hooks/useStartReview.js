import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { startReview } from "../api/core";

// The quiet text link the review line and the review page use for their actions.
export const REVIEW_LINK =
  "inline-flex min-h-11 cursor-pointer items-center bg-transparent p-0 text-small text-accent-strong underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet aria-disabled:cursor-default aria-disabled:opacity-60";

/*
 * Starts a review ("due" or "weakest") and opens it. A second press while one
 * is starting is ignored. When it cannot start, `message` is the copy key to
 * show: "nothing to review right now" for a 409, else a try-again line.
 */
export function useStartReview() {
  const navigate = useNavigate();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  const start = async (mode) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      const { data } = await startReview(mode);
      navigate(`/today/review?id=${data.id}`);
    } catch (error) {
      setMessage(error?.response?.status === 409 ? "review.nothingNow" : "review.startError");
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return { start, pending, message };
}
