import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getGrammarTopic, startGrammarSession } from "../api/grammar";
import { useAuth } from "../contexts/AuthContext";
import { Button, Example, ReadingMarkdown, Formula, SheetGap, SheetHeading } from "../components/ui";
import { PageState } from "../components/patterns";
import { ReadingMeta, ReadingSheet } from "../components/patterns/reading";

/*
 * A grammar topic, opened (/grammar/topics/:slug), on the Reading pattern:
 * one reading sheet on the sky, the way back to the library first, then the
 * level, the category and the mastery as chips, the title, and the topic:
 * explanation, formula, examples, exceptions, common mistakes, then the
 * drill. The language being learned comes first; for a learner of English
 * the example and its translation swap. A topic with no drill items yet
 * offers no drill, only a calm line.
 */

// A drill session serves at most this many items (StartSessionView).
const DRILL_SIZE = 10;

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id}>
      <SheetHeading>
        <span id={id}>{title}</span>
      </SheetHeading>
      {children}
      <SheetGap />
    </section>
  );
}

function masteryNote(topic, t) {
  const percent = Math.round(topic.mastery || 0);
  if (topic.status === "mastered") return t("grammar.topic.mastered");
  if (!topic.status || topic.status === "not_started") return t("grammar.topic.notStarted");
  return t("grammar.topic.inProgress", { percent });
}

// Keyed by slug, so moving to another topic starts from a clean state.
export default function GrammarTopic() {
  const { slug } = useParams();
  return <TopicSheet key={slug} slug={slug} />;
}

function TopicSheet({ slug }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [topic, setTopic] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [starting, setStarting] = useState(false);
  const [drillFailed, setDrillFailed] = useState(false);
  const messageRef = useRef(null);
  const titleRef = useRef(null);
  // A drill that starts after the learner left opens nothing.
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    getGrammarTopic(slug)
      .then((res) => {
        if (live) setTopic(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [slug, attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: topic !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setTopic(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const handleStartDrill = async () => {
    setStarting(true);
    setDrillFailed(false);
    try {
      const res = await startGrammarSession({ topicId: topic.id, mode: "drill" });
      if (!mounted.current) return;
      sessionStorage.setItem(`grammar_session_${res.data.session_id}`, JSON.stringify(res.data));
      navigate(`/grammar/drill/${res.data.session_id}`);
    } catch {
      if (!mounted.current) return;
      setDrillFailed(true);
      setStarting(false);
    }
  };

  const back = { to: "/grammar/library", label: t("grammar.library.title") };

  if (failed) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="error" on="panel" message={t("grammar.topic.error")} onRetry={retry} messageRef={messageRef} />
      </ReadingSheet>
    );
  }

  if (!topic) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="loading" on="panel" message={t("grammar.topic.loading")} />
      </ReadingSheet>
    );
  }

  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";
  const drillCount = topic.drill_count ?? 0;

  return (
    <ReadingSheet
      back={back}
      meta={<ReadingMeta chips={[topic.cefr_level, topic.category_name, masteryNote(topic, t)]} />}
      title={topic.title}
      titleRef={titleRef}
    >
      {topic.summary && <p className="m-0 mb-8 text-body leading-[1.6] text-fg-2">{topic.summary}</p>}

      <Section id="topic-explanation" title={t("grammar.topic.explanation")}>
        <ReadingMarkdown>{topic.explanation}</ReadingMarkdown>
        {topic.formula && (
          <Formula>{topic.formula}</Formula>
        )}
      </Section>

      {topic.examples?.length > 0 && (
        <Section id="topic-examples" title={t("lesson.examples")}>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {topic.examples.map((ex, i) => (
              <li key={i}>
                <Example
                  text={learnsEnglish ? ex.en : ex.fr}
                  translation={learnsEnglish ? ex.fr : ex.en}
                  lang={lang}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {topic.exceptions?.length > 0 && (
        <Section id="topic-exceptions" title={t("lesson.exceptions")}>
          <ul className="m-0 list-disc pl-6 text-body text-fg marker:text-fg-3">
            {topic.exceptions.map((ex, i) => (
              <li key={i} className="my-1 leading-[1.6]">{ex}</li>
            ))}
          </ul>
        </Section>
      )}

      {topic.common_mistakes?.length > 0 && (
        <Section id="topic-mistakes" title={t("grammar.topic.mistakes")}>
          <ul role="list" className="m-0 flex list-none flex-col gap-4 p-0">
            {topic.common_mistakes.map((m, i) => (
              <li key={i} className="min-w-0">
                <p className="m-0 [overflow-wrap:anywhere]">
                  <span lang={lang} aria-hidden="true" className="text-err line-through">{m.wrong}</span>
                  <span aria-hidden="true" className="px-2 text-fg-3">{"→"}</span>
                  <span lang={lang} aria-hidden="true" className="text-ok">{m.right}</span>
                  <span className="sr-only">{t("grammar.topic.mistakeReading", { wrong: m.wrong, right: m.right })}</span>
                </p>
                {m.note && <p className="m-0 mt-0.5 text-small text-fg-2">{m.note}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="topic-drill" title={t("lesson.practice")}>
        {drillCount > 0 ? (
          <>
            <p className="m-0 mb-4 text-body text-fg-2">
              {t("grammar.topic.drillHint", { count: Math.min(drillCount, DRILL_SIZE) })}
            </p>
            {drillFailed && (
              <p role="alert" className="m-0 mb-3 text-fg">{t("grammar.topic.drillError")}</p>
            )}
            <Button onClick={handleStartDrill} disabled={starting}>
              {starting ? t("grammar.topic.starting") : t("grammar.topic.startDrill")}
            </Button>
          </>
        ) : (
          <p className="m-0 text-body text-fg-2">{t("grammar.topic.noDrills")}</p>
        )}
      </Section>
    </ReadingSheet>
  );
}
