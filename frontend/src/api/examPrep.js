import client, { postKeepalive } from "./client";

export const getExamHub = () => client.get("/exam-prep/hub/");

export const getExamExercises = (section, level) =>
  client.get("/exam-prep/exercises/", { params: { section, level: level || undefined } });

export const startExamSession = (section, cefrLevel, mode = "practice") =>
  client.post("/exam-prep/sessions/start/", { section, cefr_level: cefrLevel, mode });

// Exam mode (a timed test held on the server). The level is ignored for exam
// kinds: the server draws across levels. An untimed test counts the time
// spent and has no deadline. `taskNumber` picks the task of a short writing test.
export const startExamMode = (section, { timed = true, kind = "exam_short", taskNumber } = {}) =>
  client.post("/exam-prep/sessions/start/", {
    section,
    cefr_level: "A1",
    kind,
    timed,
    ...(taskNumber ? { task_number: taskNumber } : {}),
  });

// Training: with help and without a timer. Writing takes one task (`taskNumber`),
// held on the server like an exam; reading and listening take a `level` and get a
// practice session whose questions have a tip.
export const startExamTraining = (section, { taskNumber, level } = {}) =>
  client.post("/exam-prep/sessions/start/", {
    section,
    kind: "training",
    ...(taskNumber ? { task_number: taskNumber } : {}),
    ...(level ? { cefr_level: level } : {}),
  });

// "Je bloque": two short ideas or one sentence ({ ideas, sentence }) for a writing
// training's task and the text so far. The server gives up after 20 s.
export const unblockTraining = (exerciseId, text) =>
  client.post("/exam-prep/training/unblock/", { exercise_id: exerciseId, text }, { timeout: 30000 });

// One writing task's text. The timeout lets a hung save be retried.
export const saveExamDraft = (sessionId, { exerciseId, text, seq }) =>
  client.post(
    `/exam-prep/sessions/${sessionId}/draft/`,
    { exercise_id: exerciseId, text, seq },
    { timeout: 15000 },
  );

// The same save from a page being hidden or closed: a keepalive request,
// which the browser finishes after the page is gone. It answers as
// saveExamDraft does.
export const saveExamDraftOnHide = (sessionId, { exerciseId, text, seq }) =>
  postKeepalive(`/exam-prep/sessions/${sessionId}/draft/`, { exercise_id: exerciseId, text, seq });

// Grades a writing task again after its grading failed or stalled.
export const regradeExamResponse = (responseId) =>
  client.post(`/exam-prep/responses/${responseId}/regrade/`);

// Both answer the session's clock.
export const pauseExamSession = (sessionId) => client.post(`/exam-prep/sessions/${sessionId}/pause/`);

export const unpauseExamSession = (sessionId) =>
  client.post(`/exam-prep/sessions/${sessionId}/unpause/`);

// An exam session as the server holds it: the questions without answers, the
// position, the deadline and the answers so far; or, once completed, its
// result ({ completed: true, result }).
export const resumeExamSession = (sessionId) => client.get(`/exam-prep/sessions/${sessionId}/resume/`);

// A practice session, or a reading or listening training, as the server holds it: the
// same shape as at the start, with an `answer` on each question that has one and none of
// the answers still open; or, once finished, { completed: true, result }.
export const getExamPracticeSession = (sessionId) => client.get(`/exam-prep/sessions/${sessionId}/`);

export const submitExamResponse = (sessionId, exerciseId, questionIndex, answer) =>
  client.post(`/exam-prep/sessions/${sessionId}/respond/`, {
    exercise_id: exerciseId,
    question_index: questionIndex,
    answer,
  });

// EE/EO grading is async on the backend (Celery + LLM). Poll this until
// status leaves "pending". Backend returns 202 with { response_id, status,
// poll_url } when the response is queued; this helper fetches the latest.
export const getExamResponseGrading = (responseId) =>
  client.get(`/exam-prep/responses/${responseId}/grading/`);

// Error subclass so callers can branch on .code without parsing strings.
// `code` is one of "timeout" | "not_found" | "server" | "network" | "aborted".
export class ExamGradingPollError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ExamGradingPollError";
    this.code = code;
  }
}

const aborted = () => new ExamGradingPollError("aborted", "Grading poll stopped.");

// Waits `ms`, or less when `signal` aborts (then rejects with "aborted").
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(aborted());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(aborted());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Poll the grading endpoint until grading is "done" or "failed", or until
 * `timeoutMs` elapses. Returns the final payload (which includes the
 * `grading` dict on success).
 *
 * The interval grows mildly (500ms to 1500ms) so quick-finishing grades
 * resolve fast and slow ones don't hammer the server.
 *
 * `signal` (optional, an AbortSignal): when it aborts, for example because
 * the learner left the page, the loop stops before its next request (a wait
 * between requests ends at once) and rejects with code "aborted", even
 * when a request that was already on its way answers.
 *
 * Distinguishes failure modes via `ExamGradingPollError.code`:
 *   - "timeout":   we polled until `timeoutMs` without leaving pending
 *   - "not_found": server returned 404 (response was deleted)
 *   - "server":    5xx (grading service is unavailable)
 *   - "network":   request failed before we got an HTTP status
 *   - "aborted":   `signal` aborted
 */
export async function pollExamGrading(responseId, { timeoutMs = 60000, signal } = {}) {
  const start = Date.now();
  let delay = 500;
  while (Date.now() - start < timeoutMs) {
    if (signal?.aborted) throw aborted();
    let data;
    try {
      ({ data } = await getExamResponseGrading(responseId));
    } catch (err) {
      const httpStatus = err?.response?.status;
      if (httpStatus === 404) {
        throw new ExamGradingPollError("not_found", "Response not found.");
      }
      if (httpStatus >= 500) {
        throw new ExamGradingPollError("server", "Grading service unavailable.");
      }
      throw new ExamGradingPollError("network", "Network error while polling for grading.");
    }
    if (signal?.aborted) throw aborted();
    if (data.status !== "pending") return data;
    await pause(delay, signal);
    delay = Math.min(1500, delay + 250);
  }
  throw new ExamGradingPollError("timeout", "Grading timed out.");
}

export const completeExamSession = (sessionId) =>
  client.post(`/exam-prep/sessions/${sessionId}/complete/`);
