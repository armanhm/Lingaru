import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { answerToday, getToday } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import SessionQuestion from "../components/core/SessionQuestion";
import { fullDate } from "../lib/frenchDate";
import {
  Button,
  Example,
  Prose,
  RuledList,
  Sheet,
  SheetBlock,
  SheetGap,
  SheetHeading,
  SheetLine,
  SheetTitle,
  Skeleton,
  TranslationToggle,
} from "../components/ui";

/*
 * Today's session, as one sheet: the article to read, the weather in French,
 * eight questions, the examples, and how the session was made. The server
 * never sends a solution before a question is answered; an answered question
 * comes back with its correction. French learners only.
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

// Key vocabulary entries are strings or objects; the English may be missing
// (hidden until its translation question is answered).
function vocabularyRows(entries) {
  return (entries || [])
    .map((entry, i) => {
      if (typeof entry === "string") return { fr: entry, en: "", i };
      const fr = entry?.fr || entry?.french || entry?.word || "";
      const en = entry?.en || entry?.english || "";
      return { fr, en, i };
    })
    .filter((row) => row.fr)
    .map((row) => ({
      key: `${row.i}-${row.fr}`,
      name: <span lang="fr">{row.fr}</span>,
      value: row.en,
    }));
}

function Translated({ fr, en }) {
  return (
    <>
      <Prose>
        <div lang="fr" className="whitespace-pre-line">{fr}</div>
      </Prose>
      {en ? (
        <TranslationToggle>
          <div lang="en" className="whitespace-pre-line">{en}</div>
        </TranslationToggle>
      ) : null}
    </>
  );
}

export default function Today() {
  const { user } = useAuth();
  if ((user?.target_language || "fr") === "en") return <Navigate to="/dashboard" replace />;
  return <TodaySheet />;
}

function TodaySheet() {
  const { t } = useTranslation();
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getToday()
      .then((res) => {
        if (live) setSession(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: session !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setSession(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const answer = async (item, value) => {
    const { data } = await answerToday(session.id, item.id, value);
    setSession((s) => ({
      ...s,
      answered: data.answered,
      total: data.total,
      score: data.score,
      items: s.items.map((it) =>
        it.id === item.id
          ? {
              ...it,
              answer: {
                given: value,
                correct: data.correct,
                expected: data.expected,
                explanation: data.explanation,
              },
            }
          : it,
      ),
    }));
  };

  if (failed) {
    return (
      <Sheet>
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("today.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </SheetBlock>
      </Sheet>
    );
  }

  if (!session) {
    return (
      <Sheet>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("today.loading")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-2/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-full rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const { article, weather, items, examples, steps } = session;
  const done = session.total > 0 && session.answered >= session.total;
  const weatherLine = weather
    ? t("today.weatherLine", {
        city: weather.city,
        condition: t(`today.conditions.${weather.condition}`, { defaultValue: weather.condition }),
        low: Math.round(weather.low),
        high: Math.round(weather.high),
      })
    : null;

  return (
    <Sheet>
      <SheetTitle ref={titleRef} note={<span lang="fr">{fullDate(session.date)}</span>}>
        {t("today.title")}
      </SheetTitle>
      {weatherLine && <p className="-mt-3 mb-6 text-small text-fg-2">{weatherLine}</p>}

      {article && (
        <Section id="today-read" title={t("today.read")}>
          <p lang="fr" className="m-0 mb-3 font-editorial text-[22px] leading-[1.3] text-fg">{article.title}</p>
          <Translated fr={article.article_fr} en={article.article_en} />
          {article.key_vocabulary?.length > 0 && (
            <div className="mt-4">
              <RuledList label={t("today.keyWords")} rows={vocabularyRows(article.key_vocabulary)} />
            </div>
          )}
        </Section>
      )}

      {weather && (
        <Section id="today-weather" title={t("today.weather")}>
          <Translated fr={weather.text_fr} en={weather.text_en} />
          {weather.words?.length > 0 && (
            <div className="mt-4">
              <RuledList
                label={t("today.weatherWords")}
                rows={weather.words.map((w, i) => ({
                  key: `${i}-${w.fr}`,
                  name: <span lang="fr">{w.fr}</span>,
                  value: w.en,
                }))}
              />
            </div>
          )}
        </Section>
      )}

      {items.length > 0 && (
        <Section id="today-practice" title={t("today.practice")} note={`${session.answered}/${session.total}`}>
          <ol role="list" aria-labelledby="today-practice" className="m-0 list-none p-0">
            {items.map((item) => (
              <SessionQuestion key={item.id} item={item} onAnswer={answer} />
            ))}
          </ol>
          {done && (
            <p role="status" className="m-0 mt-4 font-editorial text-[20px] text-pen">
              {t("today.scoreLine", { answered: session.answered, total: session.total, count: session.score })}
            </p>
          )}
        </Section>
      )}

      {examples?.length > 0 && (
        <Section id="today-examples" title={t("today.examples")}>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {examples.map((ex, i) => (
              <li key={i}>
                <Example text={ex.fr} translation={ex.en} lang="fr" />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {steps?.length > 0 && (
        <SheetLine>
          <details className="max-w-[70ch]">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-small text-accent-strong underline">
              {t("today.howMade")}
            </summary>
            <RuledList label={t("today.howMade")} rows={steps.map((s, i) => ({ key: `${i}`, rank: i + 1, name: s, value: "" }))} />
          </details>
        </SheetLine>
      )}
    </Sheet>
  );
}
