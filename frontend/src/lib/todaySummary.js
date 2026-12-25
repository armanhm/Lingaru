/**
 * Build a concise, factual 1-line personalization cue for Today's header from
 * the session's real data (returning mistakes, target points and article topic).
 * Returns an empty string when there is nothing concrete to say.
 */
export function sessionReasonLine(t, { returningMistakes = 0, targets = [], topicPhrase = "" } = {}) {
  const mistakes = Number(returningMistakes) || 0;
  const targetCount = (targets || []).filter((point) => point?.label_fr).length;
  const topic = (topicPhrase || "").trim();

  if (mistakes > 0 && topic) {
    return t("today.summary.mistakesAndTopic", { count: mistakes, topic });
  }
  if (mistakes > 0) {
    return t("today.summary.mistakesOnly", { count: mistakes });
  }
  if (targetCount > 0 && topic) {
    return t("today.summary.targetsAndTopic", { count: targetCount, topic });
  }
  if (targetCount > 0) {
    return t("today.summary.targetsOnly", { count: targetCount });
  }
  if (topic) {
    return t("today.summary.topicOnly", { topic });
  }
  return "";
}

/**
 * The article's topic as it reads mid-sentence ("l'économie", "the economy"),
 * or "" when the session has none worth naming.
 */
export function topicPhrase(t, topic) {
  return topic && topic !== "misc" ? t(`today.topicPhrase.${topic}`, { defaultValue: "" }) : "";
}

/** The one line that says what a session is built around ("" when there is nothing to say). */
export function sessionSummary(t, session) {
  return sessionReasonLine(t, {
    returningMistakes: session.returning_mistakes,
    targets: session.targets,
    topicPhrase: topicPhrase(t, session.article?.topic),
  });
}

// The writing and speaking items; an old session has none.
const PRACTICE_KINDS = new Set(["write", "speak"]);

/**
 * How far a session is. The counters come from the items themselves, so
 * answers that return out of order can never leave them stale.
 * `done` is about the questions; writing and speaking never count towards it
 * or the score. `finished` is the whole session: nothing left to answer, write
 * or say (sent, marked or skipped).
 */
export function sessionProgress(session) {
  const items = session.items || [];
  const total = items.length;
  const answered = items.filter((it) => it.answer).length;
  const practice = (session.practice || []).filter((item) => PRACTICE_KINDS.has(item.kind));
  const practiceLeft = practice.filter((item) => !item.answer);
  const started = answered > 0 || practiceLeft.length < practice.length;
  return {
    total,
    answered,
    score: items.filter((it) => it.answer?.correct).length,
    helped: items.filter((it) => it.answer?.correct && it.answer?.helped).length,
    done: total > 0 && answered >= total,
    practice,
    writeOpen: practiceLeft.some((item) => item.kind === "write"),
    speakOpen: practiceLeft.some((item) => item.kind === "speak"),
    started,
    finished: started && answered >= total && practiceLeft.length === 0,
  };
}

const QUESTIONS_LINE = { both: "questionsBoth", write: "questionsWrite", speak: "questionsSpeak", none: "questions" };

/**
 * The line under the title, once the session is started: the questions left,
 * then the writing and speaking still open (neither answered nor skipped).
 * Before starting it is empty, so it never repeats or disagrees with the
 * minutes of the first page's Daily Goal widget.
 */
export function sessionLine(t, { started, total, answered, writeOpen, speakOpen }) {
  if (!started) return "";
  const open = writeOpen && speakOpen ? "both" : writeOpen ? "write" : speakOpen ? "speak" : "none";
  const questionsLeft = total - answered;
  if (questionsLeft > 0) return t(`today.line.${QUESTIONS_LINE[open]}`, { count: questionsLeft });
  return open === "none" ? t("today.line.done") : t(`today.line.${open}`);
}
