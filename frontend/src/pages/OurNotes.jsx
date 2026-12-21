import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { listNotes } from "../api/notes";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { Button } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader, StatCard, Tile, TileGrid } from "../components/patterns/library";

/*
 * Our notes, a Library page on the sky (for learners of English only): the
 * total of words with the way into the review, then the notes in number
 * order as tiles, each with its date and its number of words.
 */

// A date from the API ("2026-11-02") is a day, not an instant: it is read
// as that day where the learner is, never as UTC midnight.
function formatDay(dateStr, locale) {
  if (!dateStr) return null;
  try {
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(dateStr);
    return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric" }).format(date);
  } catch {
    return dateStr;
  }
}

const wordsIn = (note) => note.word_count ?? note.vocabulary?.length ?? 0;

export default function OurNotes() {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [notes, setNotes] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  const isEn = user?.target_language === "en";
  const dateLocale = i18n.language?.startsWith("fr") ? "fr-FR" : "en-US";

  useEffect(() => {
    if (!isEn) return undefined;
    let live = true;
    listNotes()
      .then((res) => {
        if (!live) return;
        const list = res.data.results || res.data || [];
        setNotes([...list].sort((a, b) => (a.note_number ?? a.id) - (b.note_number ?? b.id)));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [isEn, attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: notes !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setNotes(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  let body;
  if (!isEn) {
    body = (
      <PageState
        kind="empty"
        message={t("ourNotes.comingSoonForFrench")}
        action={
          <Button asChild variant="secondary">
            <Link to="/settings/profile">{t("nav.settings")}</Link>
          </Button>
        }
      />
    );
  } else if (failed) {
    body = <PageState kind="error" message={t("ourNotes.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (notes === null) {
    body = <PageState kind="loading" />;
  } else if (notes.length === 0) {
    body = <PageState kind="empty" message={t("ourNotes.empty")} />;
  } else {
    const total = notes.reduce((sum, note) => sum + wordsIn(note), 0);
    body = (
      <div className="space-y-6">
        <StatCard
          label={t("ourNotes.notesLabel")}
          value={t("ourNotes.wordCount", { count: total })}
          action={{ label: t("ourNotes.review.cta"), to: "/our-notes/review" }}
        />
        <TileGrid label={t("ourNotes.listLabel")}>
          {notes.map((note) => {
            const date = formatDay(note.date, dateLocale);
            const words = t("ourNotes.wordCount", { count: wordsIn(note) });
            return (
              <Tile
                key={note.id}
                title={t("ourNotes.detail.noteHeader", { number: note.note_number ?? note.number ?? note.id })}
                status={date ? `${date} · ${words}` : words}
                to={`/our-notes/${note.id}`}
              />
            );
          })}
        </TileGrid>
      </div>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.read")}
        title={t("ourNotes.pageTitle")}
        line={t("ourNotes.pageSubtitle")}
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}
