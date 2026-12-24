import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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

// The task put back as it was before a retry that could not be queued (the
// result could not be read again either).
const restored = (current, before, responseId) => {
  const task = before?.tasks.find((t) => t.response_id === responseId);
  if (!current || !task) return current;
  const tasks = current.tasks.map((t) => (t.response_id === responseId ? task : t));
  const pending = tasks.some((t) => t.grading_status === "pending" && !t.stalled);
  return { ...current, tasks, status: pending ? "grading" : before.status };
};

/**
 * The result of a writing exam, graded on the server: while its status is
 * "grading", Resume is asked again every POLL_MS (not after leaving).
 * `retry(responseId)` shows the task as being graded at once, queues its
 * grading again and starts asking anew; answers read while a retry is on its
 * way are dropped, so none brings the old failure back. A refused retry reads
 * the result again (or puts the task back as it was) and sets `retryFailedId`.
 */
export function useWritingResult(sessionId) {
  const [result, setResult] = useState(null);
  const [retryFailedId, setRetryFailedId] = useState(null);
  // Bumped by every queued retry.
  const [round, setRound] = useState(0);
  const sendingRef = useRef(new Set());
  const resultRef = useRef(result);
  useLayoutEffect(() => {
    resultRef.current = result;
  });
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
          // Read before a retry was queued: it may still say the task failed.
          if (data?.completed && sendingRef.current.size === 0) setResult(data.result);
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
      const before = resultRef.current;
      setResult((current) => queued(current, responseId));
      try {
        await regradeExamResponse(responseId);
        setResult((current) => queued(current, responseId));
        setRound((n) => n + 1);
      } catch {
        try {
          const { data } = await resumeExamSession(sessionId);
          if (data?.completed) setResult(data.result);
          else setResult((current) => restored(current, before, responseId));
        } catch {
          setResult((current) => restored(current, before, responseId));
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
