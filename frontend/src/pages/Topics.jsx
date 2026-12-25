import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getTopics } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";

// The seed content bundles C1 and C2 as one difficulty_level 5, so the two
// share one chip, labelled C1-C2 (a fixed label, like the CEFR names).
const LEVELS = [
  { key: "A1", difficulty: 1, label: "A1" },
  { key: "A2", difficulty: 2, label: "A2" },
  { key: "B1", difficulty: 3, label: "B1" },
  { key: "B2", difficulty: 4, label: "B2" },
  { key: "C", difficulty: 5, label: "C1-C2" },
];

const levelKeyFor = (targetLevel) => {
  if (targetLevel === "C1" || targetLevel === "C2") return "C";
  return LEVELS.some((l) => l.key === targetLevel) ? targetLevel : null;
};

/*
 * Topics, a Library page on the sky: the levels are the header's chips, the
 * topics of the chosen level a grid of tiles, each with its French name, the
 * English one beneath, its lessons and, when the API sends the learner's
 * progress, a bar.
 */
export default function Topics() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // AuthContext loads the profile asynchronously, so the chip is corrected
  // below, while drawing, once target_level is known.
  const [activeLevel, setActiveLevel] = useState(() => levelKeyFor(user?.target_level) ?? "B2");
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  const [seenTarget, setSeenTarget] = useState(user?.target_level);
  if (seenTarget !== user?.target_level) {
    setSeenTarget(user?.target_level);
    const key = levelKeyFor(user?.target_level);
    if (key) setActiveLevel(key);
  }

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

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: topics !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setTopics(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const level = LEVELS.find((l) => l.key === activeLevel);
  const visible = useMemo(
    () => (topics || []).filter((topic) => topic.difficulty_level === level.difficulty),
    [topics, level],
  );

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("topics.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (topics === null) {
    body = <PageState kind="loading" message={t("topics.loading")} />;
  } else if (visible.length === 0) {
    body = <PageState kind="empty" message={t("topics.empty", { level: level.label })} />;
  } else {
    body = (
      <TileGrid label={t("topics.shelfLabel", { level: level.label })}>
        {visible.map((topic) => {
          const count = topic.lesson_count ?? 0;
          const known = Number.isInteger(topic.completed_lessons);
          const english = topic.name_en && topic.name_en !== topic.name_fr ? topic.name_en : null;
          return (
            <Tile
              key={topic.id}
              title={
                <>
                  <span lang="fr">{topic.name_fr}</span>{" "}
                  {english && (
                    <span lang="en" className="block text-small font-normal text-fg-2">
                      {english}
                    </span>
                  )}
                </>
              }
              status={
                known
                  ? t("topics.lessonsDone", { done: topic.completed_lessons, count })
                  : t("topics.lessons", { count })
              }
              progress={known && count > 0 ? topic.completed_lessons / count : undefined}
              to={`/topics/${topic.id}`}
            />
          );
        })}
      </TileGrid>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.read")}
        title={t("topics.title")}
        line={t("topics.description")}
        filters={
          topics !== null && !failed
            ? {
                label: t("topics.levelsLabel"),
                options: LEVELS.map((l) => ({ value: l.key, label: l.label })),
                value: activeLevel,
                onChange: setActiveLevel,
              }
            : undefined
        }
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}
