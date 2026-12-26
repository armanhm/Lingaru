import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { useSaveWords } from "../hooks/useSaveWords";
import { getLesson } from "../api/content";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import VideoSection from "../components/VideoSection";
import { Button, Example, MarginNote, ReadingMarkdown, Formula, SheetHeading, SheetLine, SheetSection } from "../components/ui";
import { PageState } from "../components/patterns";
import { MarkedText, ReadingMeta, ReadingSheet, ReadingTools } from "../components/patterns/reading";
import { frenchSpaces } from "../lib/text";

/*
 * A lesson, opened: the Reading pattern on the sky (<Surface sky> in
 * App.jsx). On the reading sheet: the way back to the topic, the lesson's
 * type as a chip, the title, then the sections in the order they have always
 * had (video, vocabulary, grammar rules, reading, practice). The language
 * being learned comes first and its translation beneath; for a learner of
 * English the word and its translation swap, as they always did. Each
 * reading text has the lesson's vocabulary marked (a tap gives the meaning,
 * "Look it up" opens the dictionary at that word and "Save to flashcards"
 * adds it to the learner's own cards), then Listen and the translation.
 */

// The API's lesson types (and their older spellings) and their labels'
// keys under topic.types, as the topic page names them.
const TYPE_KEYS = { vocab: "vocabulary", vocabulary: "vocabulary", grammar: "grammar", text: "text", reading: "text" };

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
        <AudioPlayButton text={headword} lang={lang} />
      </div>
      {word.pronunciation && !learnsEnglish && (
        <p className="m-0 font-mono text-small text-fg-2">/{word.pronunciation}/</p>
      )}
      <p className="m-0 text-body text-fg-2">{translation}</p>
      {sentence && (
        <div className="mt-2 flex min-w-0 items-start gap-1">
          <Example text={sentence} lang={lang} />
          <AudioPlayButton text={sentence} lang={lang} />
        </div>
      )}
    </li>
  );
}

function Vocabulary({ items, learnsEnglish, lang, t }) {
  if (!items || items.length === 0) return null;
  return (
    <SheetSection id="lesson-vocabulary" title={t("lesson.vocabulary")} note={items.length}>
      <ul role="list" aria-label={t("lesson.vocabulary")} className="m-0 list-none p-0">
        {items.map((word) => (
          <Entry key={word.id} word={word} learnsEnglish={learnsEnglish} lang={lang} />
        ))}
      </ul>
    </SheetSection>
  );
}

function GrammarRules({ rules, lang, t }) {
  if (!rules || rules.length === 0) return null;
  return (
    <SheetSection id="lesson-grammar" title={t("lesson.grammar")} note={rules.length}>
      {rules.map((rule) => (
        <article key={rule.id} className="mb-8 last:mb-0">
          <SheetHeading level={3}>{rule.title}</SheetHeading>
          <ReadingMarkdown>{rule.explanation}</ReadingMarkdown>
          {rule.formula && (
            <Formula>{rule.formula}</Formula>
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
    </SheetSection>
  );
}

const NO_ITEMS = [];

// A lesson's title has no language of its own and the French course mixes
// French and English ones. Known to be French: the titles seed_topics_fr
// builds, one that is also the title of the lesson's reading text, and the
// quiz of a French note. Any other stays unmarked.
function isFrenchTitle({ title, topic, content, reading_texts: texts }) {
  const built = ["Vocabulaire", "Expressions clés", "Lecture"].map((kind) => `${kind} : ${topic?.name_fr}`);
  return built.includes(title) || content?.note_id != null || Boolean(texts?.some((text) => text.title === title));
}

// Each text in the language being learned, with the lesson's vocabulary
// (`items`) marked, then Listen and the translation. A learner of English
// with no English text reads the French one, unmarked (its words are not the
// ones being learned).
function Reading({ texts, learnsEnglish, items, actions, t }) {
  if (!texts || texts.length === 0) return null;
  return (
    <SheetSection id="lesson-reading" title={t("lesson.reading")} note={texts.length}>
      {texts.map((text) => {
        const inEnglish = learnsEnglish && Boolean(text.content_en);
        const body = inEnglish ? text.content_en : text.content_fr;
        const other = inEnglish ? text.content_fr : learnsEnglish ? null : text.content_en;
        const bodyLang = inEnglish ? "en" : "fr";
        const otherLang = inEnglish ? "fr" : "en";
        const learned = inEnglish === learnsEnglish;
        return (
          <article key={text.id} className="mb-12 last:mb-0">
            {text.title && <SheetHeading level={3}>{frenchSpaces(text.title, bodyLang)}</SheetHeading>}
            <MarkedText
              text={body || ""}
              items={learned ? items : NO_ITEMS}
              lang={bodyLang}
              meaningLang={otherLang}
              actions={learned ? actions : undefined}
            />
            <ReadingTools
              listen={body ? { text: body, lang: bodyLang, label: t("lesson.listenReading") } : null}
              translation={other ? { text: other, lang: otherLang } : null}
            />
          </article>
        );
      })}
    </SheetSection>
  );
}

// The quiz gives every question of the lesson, those from its video too, so
// this counts them all.
function Practice({ questions, lessonId, t }) {
  const count = questions?.length || 0;
  if (count === 0) return null;
  return (
    <SheetSection id="lesson-practice" title={t("lesson.practice")}>
      <SheetLine>
        <p className="m-0 mb-4 text-fg-2">{t("lesson.questions", { count })}</p>
      </SheetLine>
      <Button asChild>
        <Link to={`/practice/quiz/${lessonId}`}>{t("lesson.startQuiz")}</Link>
      </Button>
    </SheetSection>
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
  const navigate = useNavigate();
  const [lesson, setLesson] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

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

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: lesson !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setLesson(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const learnsEnglish = (user?.target_language || lesson?.language || "fr") === "en";
  const vocabulary = lesson ? lesson.vocabulary || lesson.vocab : null;

  // The words marked in the reading texts: the lesson's vocabulary, in the
  // language being learned, each with its meaning in the other language.
  // Kept for the lesson, so MarkedText does not mark the texts again on
  // every render.
  const known = useMemo(
    () =>
      (vocabulary || [])
        .map((word) => ({ text: learnsEnglish ? word.english : word.french, meaning: learnsEnglish ? word.french : word.english }))
        .filter((item) => item.text),
    [vocabulary, learnsEnglish],
  );
  const { saveAction } = useSaveWords({ words: known.map((k) => k.text), source: "lesson", sourceId: lesson?.id });

  const allTopics = { to: "/topics", label: t("lesson.allTopics") };

  if (failed) {
    return (
      <ReadingSheet back={allTopics}>
        <PageState kind="error" on="panel" message={t("lesson.error")} onRetry={retry} messageRef={messageRef} />
      </ReadingSheet>
    );
  }

  if (!lesson) {
    return (
      <ReadingSheet back={allTopics}>
        <PageState kind="loading" on="panel" message={t("lesson.loading")} />
      </ReadingSheet>
    );
  }

  const isStaff = user?.is_staff || false;
  const videoQuestions = (lesson.questions || []).filter((q) => q.source === "video");
  const lang = learnsEnglish ? "en" : "fr";
  const topic = lesson.topic;
  // The topic of the French notes' quizzes is in no list: back to the note.
  const noteId = learnsEnglish ? null : lesson.content?.note_id;
  const topicBack = topic ? { to: `/topics/${topic.id}`, label: <span lang="fr">{topic.name_fr}</span> } : allTopics;
  const back = noteId != null ? { to: `/our-notes/${noteId}`, label: t("ourNotes.review.fullNote") } : topicBack;
  const typeKey = TYPE_KEYS[lesson.type];

  const lookUp = {
    label: t("reading.lookUp"),
    onClick: (item) => navigate(`/dictionary?word=${encodeURIComponent(item.text)}`),
  };
  const wordActions = (item) => [lookUp, saveAction(item)];

  return (
    <ReadingSheet
      back={back}
      meta={typeKey ? <ReadingMeta chips={[t(`topic.types.${typeKey}`)]} /> : null}
      title={!learnsEnglish && isFrenchTitle(lesson) ? <span lang="fr">{frenchSpaces(lesson.title, "fr")}</span> : lesson.title}
      titleRef={titleRef}
    >
      <VideoSection
        video={lesson.video}
        lessonId={id}
        isStaff={isStaff}
        lessonQuestionCount={videoQuestions.length}
        learnsEnglish={learnsEnglish}
      />
      <Vocabulary items={vocabulary} learnsEnglish={learnsEnglish} lang={lang} t={t} />
      <GrammarRules rules={lesson.grammar_rules} lang={lang} t={t} />
      <Reading texts={lesson.reading_texts} learnsEnglish={learnsEnglish} items={known} actions={wordActions} t={t} />
      <Practice questions={lesson.questions} lessonId={id} t={t} />
    </ReadingSheet>
  );
}
