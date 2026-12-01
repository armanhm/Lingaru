import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getTopic } from "../api/content";
import { getTopicProgress } from "../api/progress";
import { COVER, coverColor } from "../lib/coverColor";
import { CheckIcon, GrammarIcon, TextIcon, VocabularyIcon } from "../components/icons";
import {
  Button,
  MarginNote,
  SHEET_FOCUS,
  Sheet,
  SheetBlock,
  SheetGap,
  SheetHeading,
  SheetLine,
  SheetTitle,
  Skeleton,
  cx,
} from "../components/ui";

/*
 * A topic, opened: one clean sheet with a thin band in the colour the
 * notebook has on the shelf (the fixed --nb-* cover colours, shared through
 * lib/coverColor.js). The lessons are a list of links with
 * dotted leaders. Progress is fetched on its own: when it fails the lessons
 * still show, only the note and the ticks go.
 */

// The API's lesson types and their older spellings.
const TYPES = {
  vocab: { key: "vocabulary", Icon: VocabularyIcon },
  vocabulary: { key: "vocabulary", Icon: VocabularyIcon },
  grammar: { key: "grammar", Icon: GrammarIcon },
  text: { key: "text", Icon: TextIcon },
  reading: { key: "text", Icon: TextIcon },
};

function Lesson({ t, lesson, done }) {
  const type = TYPES[lesson.type];
  return (
    <li className="min-w-0">
      <Link
        to={`/lesson/${lesson.id}`}
        className={cx("flex min-h-11 min-w-0 items-start gap-3 py-2.5 leading-6 text-fg hover:text-accent-strong", SHEET_FOCUS)}
      >
        {type && <type.Icon size={20} className="mt-0.5 shrink-0 text-fg-2" />}
        <span className="min-w-0 [overflow-wrap:anywhere]" data-testid="lesson-title">{lesson.title}</span>
        <span
          aria-hidden="true"
          className="mb-2 hidden min-w-4 flex-1 self-end border-b-2 border-dotted border-pencil opacity-70 sm:block"
        />
        {type && <span className="ml-auto shrink-0 whitespace-nowrap text-fg-2">{t(`topic.types.${type.key}`)}</span>}
        {done && (
          <span className="mt-0.5 shrink-0 text-pen">
            <CheckIcon size={18} />
            <span className="sr-only">{t("topic.completed")}</span>
          </span>
        )}
      </Link>
    </li>
  );
}

// Keyed by id, so moving to another topic starts from a clean state.
export default function TopicDetail() {
  const { id } = useParams();
  return <TopicSheet key={id} id={id} />;
}

function TopicSheet({ id }) {
  const { t } = useTranslation();
  const [topic, setTopic] = useState(null);
  // null: unknown (loading, or the request failed).
  const [completed, setCompleted] = useState(null);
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
      .catch(() => {});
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
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const back = (
    <SheetLine>
      <Link to="/topics" className={cx("sheet-hit relative text-fg-2 hover:text-accent-strong", SHEET_FOCUS)}>
        {t("topic.back")}
      </Link>
    </SheetLine>
  );

  if (failed) {
    return (
      <Sheet>
        {back}
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("topic.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </SheetBlock>
      </Sheet>
    );
  }

  if (!topic) {
    return (
      <Sheet>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("topic.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-2/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-full rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const lessons = topic.lessons || [];
  const doneCount = completed ? lessons.filter((l) => completed.has(l.id)).length : 0;
  const note =
    completed && lessons.length > 0 ? (
      <MarginNote
        full={
          doneCount > 0
            ? t("topic.done", { done: doneCount, count: lessons.length })
            : t("topic.count", { count: lessons.length })
        }
      />
    ) : undefined;
  const english = topic.name_en && topic.name_en !== topic.name_fr ? topic.name_en : null;

  return (
    <Sheet className="overflow-hidden">
      <span
        aria-hidden="true"
        data-testid="topic-band"
        className={cx("absolute inset-x-0 top-0 h-1.5", COVER[coverColor(topic.id)])}
      />
      {back}
      <SheetTitle ref={titleRef} note={note}>{topic.name_fr}</SheetTitle>
      {english && (
        <SheetLine className="-mt-3 mb-2 md:-mt-5">
          <p className="m-0 text-fg-2">{english}</p>
        </SheetLine>
      )}
      {topic.description && (
        <SheetLine className="mb-2">
          <p className="m-0 text-fg-2">{topic.description}</p>
        </SheetLine>
      )}
      <SheetGap />
      <section aria-labelledby="topic-lessons">
        <SheetHeading>
          <span id="topic-lessons">{t("topic.lessons")}</span>
        </SheetHeading>
        {lessons.length === 0 ? (
          <SheetLine>
            <p className="m-0 text-fg-2">{t("topic.noLessons")}</p>
          </SheetLine>
        ) : (
          <ol role="list" aria-label={t("topic.lessonsLabel")} className="m-0 list-none p-0">
            {lessons.map((lesson) => (
              <Lesson key={lesson.id} t={t} lesson={lesson} done={Boolean(completed?.has(lesson.id))} />
            ))}
          </ol>
        )}
      </section>
    </Sheet>
  );
}
