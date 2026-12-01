import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getTopics } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import { coverColor } from "../lib/coverColor";
import { Button, NotebookCover, PageHeader, Shelf, Skeleton, cx } from "../components/ui";

// The seed content bundles C1 and C2 as one difficulty_level 5, so the two
// share one chip. The en dash is part of the fixed label, like the CEFR names.
const LEVELS = [
  { key: "A1", difficulty: 1, label: "A1" },
  { key: "A2", difficulty: 2, label: "A2" },
  { key: "B1", difficulty: 3, label: "B1" },
  { key: "B2", difficulty: 4, label: "B2" },
  { key: "C", difficulty: 5, label: "C1–C2" },
];

const levelKeyFor = (targetLevel) => {
  if (targetLevel === "C1" || targetLevel === "C2") return "C";
  return LEVELS.some((l) => l.key === targetLevel) ? targetLevel : null;
};

export default function Topics() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // AuthContext loads the profile asynchronously, so the effect below
  // corrects the chip once target_level is known.
  const [activeLevel, setActiveLevel] = useState(() => levelKeyFor(user?.target_level) ?? "B2");
  const messageRef = useRef(null);
  const retrying = useRef(false);

  useEffect(() => {
    const key = levelKeyFor(user?.target_level);
    if (key) setActiveLevel(key);
  }, [user?.target_level]);

  useEffect(() => {
    let live = true;
    getTopics()
      .then((res) => {
        if (live) setTopics(res.data.results || res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry fails again, focus returns to the message.
  useEffect(() => {
    if (failed && retrying.current) {
      messageRef.current?.focus();
      retrying.current = false;
    }
  }, [failed]);

  const retry = useCallback(() => {
    retrying.current = true;
    setFailed(false);
    setTopics(null);
    setAttempt((a) => a + 1);
  }, []);

  const level = LEVELS.find((l) => l.key === activeLevel);
  const visible = useMemo(
    () => (topics || []).filter((topic) => topic.difficulty_level === level.difficulty),
    [topics, level],
  );

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader title={t("topics.title")} subtitle={t("topics.description")} />

      {failed ? (
        <div>
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
            {t("topics.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </div>
      ) : topics === null ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("topics.loading")}</span>
          <div aria-hidden="true" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="aspect-[3/4] w-full rounded-lg" />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div role="group" aria-label={t("topics.levelsLabel")} className="mb-5 flex flex-wrap gap-2">
            {LEVELS.map((l) => {
              const selected = l.key === activeLevel;
              return (
                <button
                  key={l.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveLevel(l.key)}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-4 text-body font-medium transition-colors duration-150 ease-out",
                    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
                    selected
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-line text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
          {visible.length === 0 ? (
            <p className="text-body text-fg-2">{t("topics.empty", { level: level.label })}</p>
          ) : (
            <Shelf label={t("topics.shelfLabel", { level: level.label })}>
              {visible.map((topic) => {
                const known = Number.isInteger(topic.completed_lessons);
                return (
                  <NotebookCover
                    key={topic.id}
                    to={`/topics/${topic.id}`}
                    title={topic.name_fr}
                    subtitle={topic.name_en}
                    meta={t("topics.lessons", { count: topic.lesson_count })}
                    done={known ? topic.completed_lessons : 0}
                    total={known ? topic.lesson_count : undefined}
                    colorKey={coverColor(topic.id)}
                  />
                );
              })}
            </Shelf>
          )}
        </>
      )}
    </div>
  );
}
