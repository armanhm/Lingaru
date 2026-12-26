import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getTopic } from "../api/content";
import { getTopicProgress } from "../api/progress";
import { isFrenchTitle } from "../lib/lessonTitle";
import { PageState } from "../components/patterns";
import {
  ContinueCard,
  LIBRARY_PAGE,
  LIBRARY_SKY_LINK,
  LibraryHeader,
  Tile,
  TileGrid,
} from "../components/patterns/library";

/*
 * A topic, opened: a Library page on the sky, of one family with Topics. The
 * way back, then the header (the French name, the progress as its line), the
 * English name and the description, a card to continue with the first lesson
 * not done, and the lessons in order as tiles. Progress is fetched on its
 * own: when it fails the lessons still show, only the line, the card and the
 * "Completed" words go.
 */

// The API's lesson types and their older spellings, as keys under topic.types.
const TYPES = {
  vocab: "vocabulary",
  vocabulary: "vocabulary",
  grammar: "grammar",
  text: "text",
  reading: "text",
};

// Keyed by id, so moving to another topic starts from a clean state.
export default function TopicDetail() {
  const { id } = useParams();
  return <TopicPage key={id} id={id} />;
}

function TopicPage({ id }) {
  const { t } = useTranslation();
  const [topic, setTopic] = useState(null);
  // null: unknown (loading, or the request failed).
  const [completed, setCompleted] = useState(null);
  const [progressFailed, setProgressFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getTopic(id)
      .then((res) => {
        if (live) setTopic(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    getTopicProgress(id)
      .then((res) => {
        if (live) setCompleted(new Set(res.data.completed_lesson_ids || []));
      })
      .catch(() => {
        if (live) setProgressFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: topic !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setTopic(null);
    setCompleted(null);
    setProgressFailed(false);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const lessons = topic?.lessons || [];
  const typeLabel = (lesson) => (TYPES[lesson.type] ? t(`topic.types.${TYPES[lesson.type]}`) : "");

  // The header's line: the progress once it is known, its room kept while it
  // loads, none when it failed or there is nothing to count.
  let line;
  if (topic && lessons.length > 0 && !progressFailed) {
    if (!completed) line = "";
    else {
      const done = lessons.filter((l) => completed.has(l.id)).length;
      line = done > 0 ? t("topic.done", { done, count: lessons.length }) : t("topic.count", { count: lessons.length });
    }
  }

  // The title of a lesson of this topic, marked when it is known to be French.
  const lessonTitle = ({ title }) => (isFrenchTitle({ title, topic }) ? <span lang="fr">{title}</span> : title);

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("topic.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (!topic) {
    body = <PageState kind="loading" message={t("topic.loading")} />;
  } else {
    const english = topic.name_en && topic.name_en !== topic.name_fr ? topic.name_en : null;
    const next = completed && lessons.find((l) => !completed.has(l.id));
    body = (
      <div className="space-y-6">
        {(english || topic.description) && (
          <p className="m-0 max-w-prose text-body text-fg">
            {english && <span lang="en">{english}</span>}
            {english && topic.description && " · "}
            {topic.description && <span>{topic.description}</span>}
          </p>
        )}
        {next && (
          <ContinueCard
            label={t("topic.continueWith")}
            title={lessonTitle(next)}
            line={typeLabel(next) || undefined}
            to={`/lesson/${next.id}`}
          />
        )}
        {lessons.length === 0 ? (
          <PageState kind="empty" message={t("topic.noLessons")} />
        ) : (
          <TileGrid label={t("topic.lessonsLabel")}>
            {lessons.map((lesson) => {
              const done = Boolean(completed?.has(lesson.id));
              // The done word comes first, so it reads before the type.
              const status = [done && t("topic.completed"), typeLabel(lesson)].filter(Boolean).join(" · ");
              return <Tile key={lesson.id} title={lessonTitle(lesson)} status={status || undefined} to={`/lesson/${lesson.id}`} />;
            })}
          </TileGrid>
        )}
      </div>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <div className="mb-2">
        <Link to="/topics" className={LIBRARY_SKY_LINK}>
          {t("topic.back")}
        </Link>
      </div>
      {topic && !failed && (
        <LibraryHeader
          eyebrow={t("shell.places.read")}
          title={<span lang="fr">{topic.name_fr}</span>}
          line={line}
          titleRef={titleRef}
        />
      )}
      {body}
    </div>
  );
}
