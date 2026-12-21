import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { startReview } from "../api/core";

const LINK_BASE =
  "inline-flex min-h-11 cursor-pointer items-center bg-transparent p-0 text-small underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet aria-disabled:cursor-default aria-disabled:opacity-60";

// The quiet text link the review page and the follow-up panels use for their
// actions, on glass or a sheet.
export const REVIEW_LINK = `${LINK_BASE} text-accent-strong`;

// The same link straight on the sky (Today's header): link-sky passes on every
// phase and weather, where accent-strong does not at night (Ruling 16).
export const SKY_LINK = `${LINK_BASE} text-link-sky`;

/*
 * Starts a review ("due" or "weakest") and opens it. A second press while one
 * is starting is ignored. When it cannot start, `message` is the copy key to
 * show: "nothing to review right now" for a 409, else a try-again line.
 * When the component that asked has gone (the learner pressed Leave while the
 * review was starting), a late answer opens nothing.
 */
export function useStartReview() {
  const navigate = useNavigate();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = async (mode) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      const { data } = await startReview(mode);
      if (mounted.current) navigate(`/today/review?id=${data.id}`);
    } catch (error) {
      if (mounted.current) setMessage(error?.response?.status === 409 ? "review.nothingNow" : "review.startError");
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return { start, pending, message };
}
