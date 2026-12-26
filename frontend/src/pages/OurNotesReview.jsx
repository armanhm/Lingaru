import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { listNotes, getNote, generateNoteQuiz } from "../api/notes";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { noteName, notesLanguage } from "../components/notes/noteName";
import { frenchSpaces } from "../lib/text";
import { Example, GLASS_FOCUS, cx } from "../components/ui";
import { Expandable, PageState } from "../components/patterns";
import { SETTINGS_ITEM_CHOSEN, SETTINGS_ITEM_HOVER } from "../components/patterns/settings/styles";
import {
  ExerciseBar,
  ExerciseCard,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * Reviewing Our notes (/our-notes/review, /our-notes/review/:id), on the
 * Exercise pattern: one note at a time in the card, its words with their
 * definitions and examples. Previous and Next, the arrow keys or a swipe of
 * the card move between notes (the card flies off, except under reduced
 * motion); Shuffle opens another at random; the list under the card jumps
 * to any note. Each move replaces the address, so the address opens the same
 * note again. An English note is called by its number, a French one by its
 * title (noteName).
 */

const SWIPE_THRESHOLD = 80; // px to commit a swipe
const FLY_DISTANCE = 600; // px off-screen
const FLY_DURATION = 300; // ms the card takes to fly off

// How many notes the jump-to list shows before "Show more".
const JUMP_LIMIT = 12;

const BACK_TO = "/our-notes";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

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

const numberOf = (note) => note.note_number ?? note.id;

// The look of an action outside a request: dimmed when it cannot act.
const INERT = "disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60";

export default function OurNotesReview() {
  const { user } = useAuth();
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const lineId = useId();
  const jumpId = useId();
  const language = notesLanguage(user);
  const dateLocale = i18n.language?.startsWith("fr") ? "fr-FR" : "en-US";

  const [notes, setNotes] = useState(null);
  const [listFailed, setListFailed] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  // The note opened at /our-notes/review (no id in the address).
  const [randomIndex, setRandomIndex] = useState(0);

  const [loaded, setLoaded] = useState(null); // { id, data } of the last note loaded
  const [noteFailed, setNoteFailed] = useState(null); // the id of a note that could not load
  const [noteAttempt, setNoteAttempt] = useState(0);

  const [quizBusy, setQuizBusy] = useState(false);
  const [quizFailed, setQuizFailed] = useState(null); // the id of the note whose quiz failed
  const quizBusyRef = useRef(false);

  const [dragging, setDragging] = useState(false);
  const [dx, setDx] = useState(0);
  const [exiting, setExiting] = useState(null); // { x } while the card flies off
  const startRef = useRef(null);
  const transitioningRef = useRef(false);
  const swipeTimeoutRef = useRef(null);
  // Set by a move to another note: the new card takes focus once it shows.
  const movedRef = useRef(false);
  const liveRef = useRef(true);
  const cardRef = useRef(null);
  const listMessageRef = useRef(null);

  useEffect(() => {
    liveRef.current = true;
    return () => {
      liveRef.current = false;
      if (swipeTimeoutRef.current) clearTimeout(swipeTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    let live = true;
    listNotes()
      .then((res) => {
        if (!live) return;
        const list = res.data.results || res.data || [];
        const sorted = [...list].sort((a, b) => numberOf(a) - numberOf(b));
        setNotes(sorted);
        setRandomIndex(Math.floor(Math.random() * sorted.length));
      })
      .catch(() => {
        if (live) setListFailed(true);
      });
    return () => {
      live = false;
    };
  }, [language, listAttempt]);

  // The note in the address (the first when it is not in the list), or the
  // one picked at random when the address has none.
  let activeIndex = -1;
  if (notes?.length) {
    activeIndex = routeId ? Math.max(0, notes.findIndex((n) => String(n.id) === String(routeId))) : randomIndex;
  }
  const head = activeIndex >= 0 ? notes[activeIndex] : null;
  const headId = head?.id;

  useEffect(() => {
    if (headId == null) return undefined;
    let live = true;
    getNote(headId)
      .then((res) => {
        if (live) setLoaded({ id: headId, data: res.data });
      })
      .catch(() => {
        if (live) setNoteFailed(headId);
      });
    return () => {
      live = false;
    };
  }, [headId, noteAttempt]);

  // After a move the new card takes focus (the control that had it may be
  // gone or disabled). Not on the first load.
  useEffect(() => {
    if (!movedRef.current) return;
    movedRef.current = false;
    focusExerciseCard();
  }, [headId]);

  // After the list's Retry, focus goes to the card (or back to the message).
  const markListRetry = useRetryFocus({
    failed: listFailed,
    ready: notes !== null,
    titleRef: cardRef,
    messageRef: listMessageRef,
  });

  const retryList = useCallback(() => {
    markListRetry();
    setListFailed(false);
    setNotes(null);
    setListAttempt((a) => a + 1);
  }, [markListRetry]);

  // The note could not load: ask again. Its Retry goes away, so the card
  // takes focus.
  const retryNote = useCallback(() => {
    setNoteFailed(null);
    setNoteAttempt((a) => a + 1);
    focusExerciseCard();
  }, []);

  const goTo = useCallback(
    (index) => {
      if (!notes || index < 0 || index >= notes.length || index === activeIndex) return;
      movedRef.current = true;
      setNoteFailed(null);
      navigate(`/our-notes/review/${notes[index].id}`, { replace: true });
    },
    [notes, activeIndex, navigate],
  );

  // Previous or Next (buttons, keys, swipe): the card flies off, then the
  // next one shows. A move while one is under way is ignored.
  const swipeTo = useCallback(
    (direction) => {
      if (transitioningRef.current || !notes) return;
      const next = direction === "next" ? activeIndex + 1 : activeIndex - 1;
      if (next < 0 || next >= notes.length) return;
      if (prefersReducedMotion()) {
        setDx(0);
        setDragging(false);
        goTo(next);
        return;
      }
      transitioningRef.current = true;
      setExiting({ x: direction === "next" ? -FLY_DISTANCE : FLY_DISTANCE });
      if (swipeTimeoutRef.current) clearTimeout(swipeTimeoutRef.current);
      swipeTimeoutRef.current = setTimeout(() => {
        swipeTimeoutRef.current = null;
        transitioningRef.current = false;
        setExiting(null);
        setDx(0);
        setDragging(false);
        goTo(next);
      }, FLY_DURATION);
    },
    [notes, activeIndex, goTo],
  );

  // Shuffle and the jump-to list move at once, but not while a card flies.
  const jump = (index) => {
    if (!transitioningRef.current) goTo(index);
  };

  const shuffle = () => {
    if (!notes || notes.length <= 1) return;
    let next;
    do {
      next = Math.floor(Math.random() * notes.length);
    } while (next === activeIndex);
    jump(next);
  };

  const words = loaded && head && loaded.id === headId ? (loaded.data?.words ?? []) : null;

  const generateQuiz = async () => {
    if (quizBusyRef.current || !words) return;
    const id = headId;
    quizBusyRef.current = true;
    setQuizBusy(true);
    setQuizFailed(null);
    try {
      const res = await generateNoteQuiz(id);
      if (!liveRef.current) return;
      const lessonId = res.data?.lesson_id ?? res.data?.id;
      if (lessonId) navigate(`/practice/quiz/${lessonId}`);
      else setQuizFailed(id);
    } catch {
      if (liveRef.current) setQuizFailed(id);
    } finally {
      quizBusyRef.current = false;
      if (liveRef.current) setQuizBusy(false);
    }
  };

  // The arrows move between notes (Escape is the bar's).
  const keys = useMemo(() => {
    if (!head) return {};
    const step = (direction) => (event) => {
      event.preventDefault();
      swipeTo(direction);
    };
    return { ArrowLeft: step("prev"), ArrowRight: step("next") };
  }, [head, swipeTo]);
  useExerciseKeys({ bindings: keys });

  /* Swipe: a horizontal drag of the card moves; a vertical one scrolls. */
  const onPointerDown = (e) => {
    if (exiting || transitioningRef.current) return;
    // Nothing is captured until the drag is clearly sideways (not a tap,
    // not a scroll).
    startRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, committed: false };
    setDx(0);
  };

  const onPointerMove = (e) => {
    const start = startRef.current;
    if (!start) return;
    const deltaX = e.clientX - start.x;
    const deltaY = e.clientY - start.y;
    if (!start.committed) {
      if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        startRef.current = null;
        return;
      }
      start.committed = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(start.pointerId);
      } catch {
        /* no pointer capture here */
      }
    }
    setDx(deltaX);
  };

  const onPointerUp = () => {
    const start = startRef.current;
    startRef.current = null;
    setDragging(false);
    if (!start?.committed) {
      setDx(0);
      return;
    }
    if (dx < -SWIPE_THRESHOLD && activeIndex < notes.length - 1) swipeTo("next");
    else if (dx > SWIPE_THRESHOLD && activeIndex > 0) swipeTo("prev");
    else setDx(0);
  };

  /* ── renders ── */
  // The bar stays in every state, so Leave (and Escape) is always there.
  let body;
  if (listFailed) {
    body = <PageState kind="error" message={t("ourNotes.error")} onRetry={retryList} messageRef={listMessageRef} />;
  } else if (notes === null) {
    body = <PageState kind="loading" className="py-16 text-center" />;
  } else if (notes.length === 0) {
    body = <PageState kind="empty" message={t("ourNotes.empty")} />;
  } else {
    const date = formatDay(head.date, dateLocale);
    const name = noteName(head, language, t);
    // The title is a quiet line where it is not the name itself.
    const title = name.lang ? "" : head.title?.trim();

    const tx = exiting ? exiting.x : dx;
    const rotate = tx * 0.04;
    const scale = exiting ? 0.95 : dragging ? 1.01 : 1;
    const transition = dragging
      ? "none"
      : `transform ${FLY_DURATION}ms cubic-bezier(.4,.9,.3,1), opacity ${FLY_DURATION}ms ease`;

    let content;
    if (noteFailed === headId) {
      content = <PageState kind="error" on="panel" message={t("ourNotes.review.loadError")} onRetry={retryNote} />;
    } else if (!words) {
      content = <PageState kind="loading" on="panel" />;
    } else {
      content = (
        <ul role="list" lang={language} className="m-0 list-none space-y-5 p-0 text-left">
          {words.map((w) => (
            <li key={w.id ?? w.word}>
              <p className="m-0 text-body text-fg [overflow-wrap:anywhere]">
                <span className="font-semibold">{w.word}</span>
                {w.definition && (
                  <>
                    {": "}
                    <span className="text-fg-2">{frenchSpaces(w.definition, language)}</span>
                  </>
                )}
              </p>
              {w.english && (
                <p lang="en" className="m-0 text-small text-fg-2">
                  {w.english}
                </p>
              )}
              {w.example && (
                <div className="mt-1 pl-4">
                  <Example text={w.example} lang={language} />
                </div>
              )}
            </li>
          ))}
        </ul>
      );
    }

    const atStart = activeIndex === 0;
    const atEnd = activeIndex === notes.length - 1;
    const quizInert = quizBusy || !words;

    body = (
      <>
        <ExerciseCard
          key={headId}
          ref={cardRef}
          labelledBy={lineId}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="touch-pan-y select-none animate-soft-zoom motion-reduce:animate-none"
          style={{
            transform: `translateX(${tx}px) rotate(${rotate}deg) scale(${scale})`,
            transition,
            opacity: exiting ? 0 : 1,
            cursor: notes.length > 1 ? "grab" : "default",
          }}
        >
          <h2 id={lineId} lang={name.lang} className="m-0 text-h3 text-fg">
            {name.text}
          </h2>
          {(date || title) && (
            <p className="m-0 mt-1 text-small text-fg-2">
              {date}
              {date && title && " · "}
              {title && <span lang="en">{title}</span>}
            </p>
          )}
          <div className="mt-6">{content}</div>
        </ExerciseCard>

        <div className="mx-auto mt-6 flex w-full max-w-[560px] flex-col items-center gap-3">
          <div className="flex w-full justify-center gap-3">
            <button
              type="button"
              onClick={() => swipeTo("prev")}
              disabled={atStart}
              aria-keyshortcuts="ArrowLeft"
              className={cx(EXERCISE_ACTION.secondary, INERT, "flex-1 sm:flex-none")}
            >
              {t("ourNotes.review.previous")}
            </button>
            <button
              type="button"
              onClick={() => swipeTo("next")}
              disabled={atEnd}
              aria-keyshortcuts="ArrowRight"
              className={cx(EXERCISE_ACTION.primary, INERT, "flex-1 sm:flex-none")}
            >
              {t("ourNotes.review.next")}
            </button>
          </div>
          <p className="m-0 text-center text-small text-fg">{t("ourNotes.review.hint")}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={shuffle}
              disabled={notes.length <= 1}
              className={cx(EXERCISE_ACTION.secondary, INERT)}
            >
              {t("ourNotes.review.shuffle")}
            </button>
            {/* aria-disabled, not disabled, so focus stays on it while the quiz is made. */}
            <button
              type="button"
              onClick={generateQuiz}
              aria-disabled={quizInert || undefined}
              aria-busy={quizBusy || undefined}
              className={cx(EXERCISE_ACTION.secondary, INERT)}
            >
              {quizBusy ? t("ourNotes.actions.generatingQuiz") : t("ourNotes.actions.generateQuiz")}
            </button>
            <Link to={`/our-notes/${headId}`} className={EXERCISE_ACTION.secondary}>
              {t("ourNotes.review.fullNote")}
            </Link>
          </div>
          {quizFailed === headId && (
            <p role="alert" className="glass m-0 rounded-panel px-4 py-2 text-small text-err">
              {t("ourNotes.actions.quizError")}
            </p>
          )}
        </div>

        <section aria-labelledby={jumpId} className="glass mx-auto mt-8 w-full max-w-[560px] rounded-panel px-5 py-5 sm:px-6">
          <h2 id={jumpId} className="m-0 text-small font-semibold text-fg">
            {t("ourNotes.review.jumpTo")}
          </h2>
          <Expandable
            className="mt-3"
            items={notes}
            shown={(_, index) => index < JUMP_LIMIT || index === activeIndex}
            listProps={{ "aria-labelledby": jumpId, className: "m-0 flex list-none flex-wrap gap-1 p-0" }}
            renderItem={(note, { index, hidden }) => {
              const current = index === activeIndex;
              const label = noteName(note, language, t);
              return (
                <li key={note.id} hidden={hidden}>
                  <button
                    type="button"
                    lang={label.lang}
                    aria-current={current ? "true" : undefined}
                    onClick={() => jump(index)}
                    className={cx(
                      "min-h-11 min-w-11 cursor-pointer rounded-full px-3.5 text-small text-fg tabular-nums",
                      "transition-colors duration-150 ease-out motion-reduce:transition-none",
                      current ? SETTINGS_ITEM_CHOSEN : SETTINGS_ITEM_HOVER,
                      GLASS_FOCUS,
                    )}
                  >
                    {label.text}
                  </button>
                </li>
              );
            }}
          />
        </section>
      </>
    );
  }

  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar
        title={t("ourNotes.review.title")}
        done={head ? activeIndex + 1 : 0}
        total={head ? notes.length : 0}
        backTo={BACK_TO}
      />
      <div className={EXERCISE_BODY}>{body}</div>
    </div>
  );
}
