// The rows of today's plan, shared by the panel and the phone bar.

// The writing and speaking rows, by kind, with the time each takes.
const PRACTICE_ROWS = {
  write: { label: "today.plan.write", minutes: 5 },
  speak: { label: "today.plan.speak", minutes: 1 },
};

function practiceValue(t, item, row) {
  const status = item.answer?.status;
  if (!status) return t("today.plan.minutes", { count: row.minutes });
  return status === "skipped" ? t("today.plan.skipped") : t("today.plan.done");
}

/** Scroll smoothly (or instantly under reduced motion) to a section of the session page and focus it. */
export function jumpToSection(targetId) {
  if (typeof document === "undefined" || !targetId) return false;
  const el = document.getElementById(targetId);
  if (!el) return false;
  const target = el.closest("section") || el;
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
  if (typeof target.focus === "function") target.focus({ preventScroll: true });
  return true;
}

/** Build ordered plan rows, the active step and overall progress ratio (0..1). */
export function buildPlanRows(t, { article, weather, answered, total, practice = [] }) {
  // Reading waits for the first question answered; a session without
  // questions counts it done once a writing or speaking answer is in.
  const practiceIn = practice.some((item) => PRACTICE_ROWS[item.kind] && item.answer?.status);
  const readDone = total > 0 ? answered > 0 : practiceIn;
  const read = article
    ? { label: "today.plan.read", minutes: 2, targetId: "today-read" }
    : weather
      ? { label: "today.plan.readWeather", minutes: 1, targetId: "today-weather" }
      : null;

  const rows = [];
  if (read) {
    rows.push({
      key: "read",
      targetId: read.targetId,
      label: t(read.label),
      value: t("today.plan.minutes", { count: read.minutes }),
      done: readDone,
    });
  }
  if (total > 0) {
    rows.push({
      key: "questions",
      targetId: "today-practice",
      label: t("today.plan.questions"),
      value: t("today.plan.progress", { answered, total }),
      done: answered >= total,
    });
  }
  for (const item of practice) {
    const row = PRACTICE_ROWS[item.kind];
    if (row) {
      rows.push({
        key: item.id,
        targetId: `today-${item.kind}-${item.id}`,
        label: t(row.label),
        value: practiceValue(t, item, row),
        done: Boolean(item.answer?.status),
      });
    }
  }
  const current = rows.find((row) => !row.done) ?? null;
  // The questions step counts its answered part while it is the current one.
  const partial = current?.key === "questions" ? answered / total : 0;
  const progress = (rows.filter((row) => row.done).length + partial) / (rows.length || 1);
  return { rows, current, progress };
}
