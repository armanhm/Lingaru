import { useCallback, useEffect, useRef, useState } from "react";
import { regradeExamResponse, resumeExamSession } from "../../api/examPrep";

const POLL_MS = 2000;

// The task as it is once its regrade is queued.
const queued = (result, responseId) =>
  result && {
    ...result,
    status: "grading",
    tasks: result.tasks.map((task) =>
      task.response_id === responseId ? { ...task, grading_status: "pending", stalled: false, grading: null } : task,
    ),
  };

/**
 * The result of a writing exam, graded on the server: while its status is
 * "grading", Resume is asked again every POLL_MS (not after leaving).
 * `retry(responseId)` queues a task's grading again and starts asking anew, so
 * an answer already on its way cannot bring the old failure back. A refused
 * retry reads the result again and sets `retryFailedId`.
 */
export function useWritingResult(sessionId) {
  const [result, setResult] = useState(null);
  const [retryFailedId, setRetryFailedId] = useState(null);
  // Bumped by every queued retry.
  const [round, setRound] = useState(0);
  const sendingRef = useRef(new Set());
  const grading = result?.status === "grading";

  useEffect(() => {
    if (!grading) return undefined;
    let live = true;
    let timer;
    const poll = () => {
      timer = setTimeout(async () => {
        try {
          const { data } = await resumeExamSession(sessionId);
          if (!live) return;
          if (data?.completed) setResult(data.result);
        } catch {
          // Asked again below.
        }
        if (live) poll();
      }, POLL_MS);
    };
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [grading, round, sessionId]);

  const retry = useCallback(
    async (responseId) => {
      if (sendingRef.current.has(responseId)) return;
      sendingRef.current.add(responseId);
      setRetryFailedId(null);
      try {
        await regradeExamResponse(responseId);
        setResult((current) => queued(current, responseId));
        setRound((n) => n + 1);
      } catch {
        try {
          const { data } = await resumeExamSession(sessionId);
          if (data?.completed) setResult(data.result);
        } catch {
          // The result on screen stays.
        }
        setRetryFailedId(responseId);
      } finally {
        sendingRef.current.delete(responseId);
      }
    },
    [sessionId],
  );

  return { result, setResult, retry, retryFailedId };
}
