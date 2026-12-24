import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getNote } from "../api/notes";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import AudioPlayButton from "../components/AudioPlayButton";
import NoteAssistant from "../components/notes/NoteAssistant";
import NoteActions from "../components/notes/NoteActions";
import { Example, SheetHeading } from "../components/ui";
import { PageState } from "../components/patterns";
import { READING_TOOL, ReadingMeta, ReadingSheet, ReadingTools } from "../components/patterns/reading";

/*
 * An Our notes page, opened: the Reading pattern on the sky (<Surface sky>
 * in App.jsx). On the reading sheet: the way back to the notes, the date,
 * the note's number as the title and its own title as a quiet line, then
 * "Review this note", then the words (each with its definition and example,
 * and their play buttons), then the note's actions and its assistant. Our
 * notes are in English: a learner of French is told they are coming.
 */

// A date from the API ("2026-11-02") is a day, not an instant: it is read
// as that day where the learner is, so it never shows as the day before.
function formatDate(dateStr, locale) {
  if (!dateStr) return null;
  try {
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(dateStr);
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(date);
  } catch {
    return dateStr;
  }
}

function Word({ item }) {
  const headword = item.word || item.english || item.headword;
  const definition = item.definition || item.meaning;
  const example = item.example || item.example_sentence;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang="en" className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        {headword && <AudioPlayButton text={headword} lang="en" />}
      </div>
      {definition && <p className="m-0 text-body text-fg-2">{definition}</p>}
      {example && (
        <div className="mt-2 flex min-w-0 items-start gap-1">
          <Example text={example} lang="en" />
          <AudioPlayButton text={example} lang="en" />
        </div>
      )}
    </li>
  );
}

// Keyed by id, so moving to another note starts from a clean state.
export default function OurNotesDetail() {
  const { id } = useParams();
  return <NoteSheet key={id} id={id} />;
}

function NoteSheet({ id }) {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null); // "not_found" | "failed"
  const [attempt, setAttempt] = useState(0);
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  const isEn = user?.target_language === "en";
  // The date is in the interface language, as on the notes list.
  const dateLocale = i18n.language?.startsWith("fr") ? "fr-FR" : "en-US";

  // Only a learner of English loads the note (Retry sets loading again).
  useEffect(() => {
    if (!isEn) return undefined;
    let live = true;
    getNote(id)
      .then((res) => {
        if (live) setNote(res.data);
      })
      .catch((err) => {
        if (live) setError(err.response?.status === 404 ? "not_found" : "failed");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id, isEn, attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed: error === "failed", ready: Boolean(note) && !loading, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setError(null);
    setLoading(true);
    setNote(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const back = { to: "/our-notes", label: t("ourNotes.detail.backToList") };

  if (!isEn) {
    return (
      <ReadingSheet back={back}>
        <PageState
          kind="empty"
          on="panel"
          message={t("ourNotes.comingSoonForFrench")}
          action={
            <Link to="/settings/profile" className={READING_TOOL}>
              {t("nav.settings")}
            </Link>
          }
        />
      </ReadingSheet>
    );
  }

  if (loading) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="loading" on="panel" />
      </ReadingSheet>
    );
  }

  // The way back is the state's own action here, not the sheet's.
  if (error === "not_found") {
    return (
      <ReadingSheet>
        <PageState
          kind="empty"
          on="panel"
          message={t("ourNotes.detail.notFound")}
          action={
            <Link to="/our-notes" className={READING_TOOL}>
              {t("ourNotes.detail.backToList")}
            </Link>
          }
        />
      </ReadingSheet>
    );
  }

  if (error) {
    return (
      <ReadingSheet back={back}>
        <PageState kind="error" on="panel" message={t("ourNotes.detail.error")} onRetry={retry} messageRef={messageRef} />
      </ReadingSheet>
    );
  }

  if (!note) return null;

  const dateLabel = formatDate(note.date, dateLocale);
  const number = note.note_number ?? note.number ?? note.id;
  const vocab = note.vocabulary || note.vocab || note.words || [];

  return (
    <ReadingSheet
      back={back}
      meta={dateLabel ? <ReadingMeta>{dateLabel}</ReadingMeta> : null}
      title={t("ourNotes.detail.noteHeader", { number })}
      titleRef={titleRef}
    >
      {note.title && <p className="m-0 text-body leading-[1.6] text-fg-2">{note.title}</p>}

      <ReadingTools>
        <Link to={`/our-notes/review/${note.id}`} className={READING_TOOL}>
          {t("ourNotes.review.ctaSingleNote")}
        </Link>
      </ReadingTools>

      {vocab.length > 0 && (
        <section aria-labelledby="note-words" className="mt-12">
          <SheetHeading note={vocab.length}>
            <span id="note-words">{t("ourNotes.detail.vocabulary")}</span>
          </SheetHeading>
          <ul role="list" aria-label={t("ourNotes.detail.vocabulary")} className="m-0 list-none p-0">
            {vocab.map((item, i) => (
              <Word key={item.id ?? `${item.word}-${i}`} item={item} />
            ))}
          </ul>
        </section>
      )}

      <div className="mt-12">
        <NoteActions noteId={note.id} />
      </div>
      <div id="assistant" className="mt-12 scroll-mt-4">
        <NoteAssistant noteId={note.id} />
      </div>
    </ReadingSheet>
  );
}
