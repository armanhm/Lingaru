import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getLesson } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import VideoSection from "../components/VideoSection";
import {
  Button,
  Example,
  MarginNote,
  Prose,
  ReadingMarkdown,
  SHEET_FOCUS,
  Sheet,
  SheetBlock,
  SheetGap,
  SheetHeading,
  SheetLine,
  SheetTitle,
  Skeleton,
  TranslationToggle,
  cx,
} from "../components/ui";

/*
 * A lesson, opened: one sheet, sections in the order they have always had
 * (video, vocabulary, grammar rules, reading, practice). The language being
 * learned comes first and its translation beneath; for a learner of English
 * the word and its translation swap, as they always did.
 */

function Section({ id, title, note, children }) {
  return (
    <section aria-labelledby={id}>
      <SheetHeading note={note}>
        <span id={id}>{title}</span>
      </SheetHeading>
      {children}
      <SheetGap />
    </section>
  );
}

function Entry({ word, learnsEnglish, lang }) {
  const headword = learnsEnglish ? word.english : word.french;
  const translation = learnsEnglish ? word.french : word.english;
  const notes = [learnsEnglish ? null : word.gender, word.part_of_speech].filter(Boolean).join(", ");
  const sentence = word.example_sentence;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        {notes && <MarginNote full={notes} />}
        <AudioPlayButton text={headword} />
      </div>
      {word.pronunciation && !learnsEnglish && (
        <p className="m-0 font-mono text-small text-fg-2">/{word.pronunciation}/</p>
      )}
      <p className="m-0 text-body text-fg-2">{translation}</p>
      {sentence && (
        <div className="mt-2 flex min-w-0 items-start gap-1">
          <Example text={sentence} lang={lang} />
          <AudioPlayButton text={sentence} />
        </div>
      )}
    </li>
  );
}

function Vocabulary({ items, learnsEnglish, lang, t }) {
  if (!items || items.length === 0) return null;
  return (
    <Section id="lesson-vocabulary" title={t("lesson.vocabulary")} note={items.length}>
      <ul role="list" aria-label={t("lesson.vocabulary")} className="m-0 list-none p-0">
        {items.map((word) => (
          <Entry key={word.id} word={word} learnsEnglish={learnsEnglish} lang={lang} />
        ))}
      </ul>
    </Section>
  );
}

function GrammarRules({ rules, lang, t }) {
  if (!rules || rules.length === 0) return null;
  return (
    <Section id="lesson-grammar" title={t("lesson.grammar")} note={rules.length}>
      {rules.map((rule) => (
        <article key={rule.id} className="mb-8 last:mb-0">
          <SheetHeading level={3}>{rule.title}</SheetHeading>
          <ReadingMarkdown>{rule.explanation}</ReadingMarkdown>
          {rule.formula && (
            <pre className="my-3 ml-4 max-w-[70ch] overflow-x-auto whitespace-pre-wrap border-l-2 border-line-strong pl-4 font-mono text-body text-fg">
              {rule.formula}
            </pre>
          )}
          {rule.examples?.length > 0 && (
            <div className="my-3">
              <p className="m-0 mb-1 text-small text-fg-2">{t("lesson.examples")}</p>
              <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
                {rule.examples.map((ex, i) => (
                  <li key={i}>
                    <Example text={ex} lang={lang} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rule.exceptions?.length > 0 && (
            <div className="my-3">
              <p className="m-0 mb-1 text-small text-fg-2">{t("lesson.exceptions")}</p>
              <ul className="m-0 list-disc pl-6 text-body text-fg marker:text-fg-3">
                {rule.exceptions.map((ex, i) => (
                  <li key={i} className="my-1 leading-[1.6]">{ex}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      ))}
    </Section>
  );
}

function Reading({ texts, learnsEnglish, t }) {
  if (!texts || texts.length === 0) return null;
  return (
    <Section id="lesson-reading" title={t("lesson.reading")} note={texts.length}>
      {texts.map((text) => {
        const body = learnsEnglish ? text.content_en || text.content_fr : text.content_fr;
        const other = learnsEnglish ? (text.content_en ? text.content_fr : null) : text.content_en;
        return (
          <article key={text.id} className="mb-8 last:mb-0">
            {text.title && <SheetHeading level={3}>{text.title}</SheetHeading>}
            <Prose>
              <div lang={body === text.content_en ? "en" : "fr"}>
                <ReadingMarkdown>{body}</ReadingMarkdown>
              </div>
            </Prose>
            {other && (
              <TranslationToggle>
                <ReadingMarkdown>{other}</ReadingMarkdown>
              </TranslationToggle>
            )}
          </article>
        );
      })}
    </Section>
  );
}

function Practice({ questions, lessonId, t }) {
  const regular = (questions || []).filter((q) => !q.prompt.startsWith("[VIDEO]"));
  if (regular.length === 0) return null;
  return (
    <Section id="lesson-practice" title={t("lesson.practice")}>
      <SheetLine>
        <p className="m-0 mb-4 text-fg-2">{t("lesson.questions", { count: regular.length })}</p>
      </SheetLine>
      <Button asChild>
        <Link to={`/practice/quiz/${lessonId}`}>{t("lesson.startQuiz")}</Link>
      </Button>
    </Section>
  );
}

// Keyed by id, so moving to another lesson starts from a clean state.
export default function LessonDetail() {
  const { id } = useParams();
  return <LessonSheet key={id} id={id} />;
}

function LessonSheet({ id }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [lesson, setLesson] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const retrying = useRef(false);

  useEffect(() => {
    let live = true;
    getLesson(id)
      .then((res) => {
        if (live) setLesson(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);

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
    setLesson(null);
    setAttempt((a) => a + 1);
  }, []);

  const backLink = (to, label) => (
    <SheetLine>
      <Link to={to} className={cx("sheet-hit relative text-fg-2 hover:text-accent-strong", SHEET_FOCUS)}>
        {label}
      </Link>
    </SheetLine>
  );

  if (failed) {
    return (
      <Sheet>
        {backLink("/topics", t("lesson.allTopics"))}
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("lesson.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </SheetBlock>
      </Sheet>
    );
  }

  if (!lesson) {
    return (
      <Sheet>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("lesson.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-2/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-full rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const isStaff = user?.is_staff || false;
  const videoQuestions = (lesson.questions || []).filter((q) => q.prompt.startsWith("[VIDEO]"));
  const learnsEnglish = (user?.target_language || lesson.language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";
  const topic = lesson.topic;

  return (
    <Sheet>
      {topic ? backLink(`/topics/${topic.id}`, topic.name_fr) : backLink("/topics", t("lesson.allTopics"))}
      <SheetTitle>{lesson.title}</SheetTitle>
      <VideoSection
        video={lesson.video}
        lessonId={id}
        isStaff={isStaff}
        lessonQuestionCount={videoQuestions.length}
        learnsEnglish={learnsEnglish}
      />
      <Vocabulary items={lesson.vocabulary || lesson.vocab} learnsEnglish={learnsEnglish} lang={lang} t={t} />
      <GrammarRules rules={lesson.grammar_rules} lang={lang} t={t} />
      <Reading texts={lesson.reading_texts} learnsEnglish={learnsEnglish} t={t} />
      <Practice questions={lesson.questions} lessonId={id} t={t} />
    </Sheet>
  );
}
