import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getGrammarTopic, startGrammarSession } from "../api/grammar";
import { useAuth } from "../contexts/AuthContext";
import {
  Button,
  Example,
  MarginNote,
  ReadingMarkdown,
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
 * A grammar topic, opened: one sheet. Explanation, formula, examples,
 * exceptions, common mistakes, then the drill. The language being learned
 * comes first; for a learner of English the example and its translation swap.
 */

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
  const retrying = useRef(false);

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
    setTopic(null);
    setAttempt((a) => a + 1);
  }, []);

  const handleStartDrill = async () => {
    setStarting(true);
    setDrillFailed(false);
    try {
      const res = await startGrammarSession({ topicId: topic.id, mode: "drill" });
      sessionStorage.setItem(`grammar_session_${res.data.session_id}`, JSON.stringify(res.data));
      navigate(`/grammar/drill/${res.data.session_id}`);
    } catch {
      setDrillFailed(true);
      setStarting(false);
    }
  };

  const backLink = (
    <SheetLine>
      <Link to="/grammar/library" className={cx("sheet-hit relative text-fg-2 hover:text-accent-strong", SHEET_FOCUS)}>
        {t("grammar.library.title")}
      </Link>
    </SheetLine>
  );

  if (failed) {
    return (
      <Sheet>
        {backLink}
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("grammar.topic.error")}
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
          <span className="sr-only">{t("grammar.topic.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-2/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-full rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";

  return (
    <Sheet>
      {backLink}
      <SheetTitle note={topic.cefr_level}>{topic.title}</SheetTitle>
      <div className="-mt-3 mb-6 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        {topic.category_name && <MarginNote full={topic.category_name} />}
        <MarginNote full={masteryNote(topic, t)} />
      </div>
      {topic.summary && <p className="m-0 mb-6 max-w-[70ch] text-fg-2">{topic.summary}</p>}

      <Section id="topic-explanation" title={t("grammar.topic.explanation")}>
        <ReadingMarkdown>{topic.explanation}</ReadingMarkdown>
        {topic.formula && (
          <pre className="my-3 ml-4 max-w-[70ch] overflow-x-auto whitespace-pre-wrap border-l-2 border-line-strong pl-4 font-mono text-body text-fg">
            {topic.formula}
          </pre>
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
        <SheetLine>
          <p className="m-0 mb-4 text-fg-2">{t("grammar.topic.drillHint")}</p>
        </SheetLine>
        {drillFailed && (
          <p role="alert" className="m-0 mb-3 text-fg">{t("grammar.topic.drillError")}</p>
        )}
        <Button onClick={handleStartDrill} disabled={starting}>
          {starting ? t("grammar.topic.starting") : t("grammar.topic.startDrill")}
        </Button>
      </Section>
    </Sheet>
  );
}
