import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getMistakes, markMistakesReviewed } from "../api/progress";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { Button, Checkbox, FilterChips } from "../components/ui";
import { PageState } from "../components/patterns";
import { Correction } from "../components/patterns/chat";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";
import MistakesByPoint from "../components/core/MistakesByPoint";

/*
 * The mistake journal, at /progress/mistakes: a library page on the sky.
 * The header's chips filter by type; under it, for a learner of French, the
 * mistakes grouped by what they are about; then the reviewed chips with the
 * "Mark N as reviewed" button once some are chosen, and the list. Each
 * mistake is a glass row: its checkbox, the question when there is one, the
 * wrong answer struck through with the right one beside it, and quiet chips
 * for its type and for "Reviewed". An entry from anywhere (an exercise, a
 * chat correction, a mini-game) is drawn the same way: no question is simply
 * no line, and a type this page does not know reads "Other". A mini-game's
 * mistake also names its game ("From Speed Round") and shows what the game
 * asked as its question; an answer with nothing given (a skip, the time up)
 * reads "No answer", not struck through. The filters live in the page's
 * state; an empty filter is not sent.
 */

const TYPES = ["gender", "conjugation", "preposition", "spelling", "meaning", "other"];

// The games whose mistakes name their game: each source's key in
// miniGames.names (the hub's own names).
const GAME_NAMES = {
  word_scramble: "wordScramble",
  match_pairs: "matchPairs",
  gender_snap: "genderSnap",
  speed_round: "speedRound",
  missing_letter: "missingLetter",
  listening_challenge: "listening",
};

const CHIP = "rounded-full border border-line px-2.5 py-0.5 text-small text-fg-2";

export default function MistakeJournal() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [filter, setFilter] = useState({ type: "", reviewed: "" });
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: "loading", mistakes: [] });
  const [selected, setSelected] = useState(() => new Set());
  const [marking, setMarking] = useState(false);
  const [markFailed, setMarkFailed] = useState(false);
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  // Each filter change, Retry and reload after marking asks again; a reply
  // that arrives after a newer request is dropped.
  useEffect(() => {
    let live = true;
    const query = {};
    if (filter.type) query.type = filter.type;
    if (filter.reviewed !== "") query.reviewed = filter.reviewed;
    getMistakes(query)
      .then((res) => {
        if (live) setState({ status: "ready", mistakes: res.data.results || [] });
      })
      .catch(() => {
        if (live) setState({ status: "error", mistakes: [] });
      });
    return () => {
      live = false;
    };
  }, [filter, attempt]);

  const markRetry = useRetryFocus({
    failed: state.status === "error",
    ready: state.status === "ready",
    titleRef,
    messageRef,
  });

  const reload = useCallback(() => {
    setState({ status: "loading", mistakes: [] });
    setAttempt((a) => a + 1);
  }, []);

  const retry = useCallback(() => {
    markRetry();
    reload();
  }, [markRetry, reload]);

  const changeFilter = (key, value) => {
    if (filter[key] === value) return;
    setState({ status: "loading", mistakes: [] });
    setFilter((f) => ({ ...f, [key]: value }));
  };

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const markReviewed = async () => {
    if (selected.size === 0 || marking) return;
    setMarking(true);
    setMarkFailed(false);
    try {
      await markMistakesReviewed([...selected]);
      setSelected(new Set());
      reload();
    } catch {
      setMarkFailed(true);
    } finally {
      setMarking(false);
    }
  };

  const typeLabel = (type) => t(`mistakeJournal.type.${TYPES.includes(type) ? type : "other"}`);
  const filtered = filter.type !== "" || filter.reviewed !== "";

  let body;
  if (state.status === "error") {
    body = <PageState kind="error" message={t("mistakeJournal.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (state.status === "loading") {
    body = <PageState kind="loading" message={t("mistakeJournal.loading")} />;
  } else if (state.mistakes.length === 0) {
    body = (
      <PageState kind="empty" message={filtered ? t("mistakeJournal.emptyFiltered") : t("mistakeJournal.empty")} />
    );
  } else {
    body = (
      <ul role="list" aria-label={t("mistakeJournal.list")} className="m-0 flex list-none flex-col gap-3 p-0">
        {state.mistakes.map((m) => (
          <li key={m.id} className="glass flex min-w-0 items-start gap-3 rounded-lg p-4">
            {/* The 44 px box pulls back so the tick lines up with the text. */}
            <div className="-my-2.5 -ml-2.5 shrink-0">
              <Checkbox
                checked={selected.has(m.id)}
                onChange={() => toggleSelect(m.id)}
                aria-label={t("mistakeJournal.select", {
                  wrong: m.user_answer || t("mistakeJournal.noAnswer"),
                  right: m.correct_answer,
                })}
              />
            </div>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {m.question_prompt && <p className="m-0 mb-2 text-small text-fg-2">{m.question_prompt}</p>}
              {m.user_answer ? (
                <Correction wrong={m.user_answer} right={m.correct_answer} />
              ) : (
                <NoAnswer right={m.correct_answer} />
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <span className={CHIP}>{typeLabel(m.mistake_type)}</span>
                {GAME_NAMES[m.source] && (
                  <span className={CHIP}>{t("mistakeJournal.fromGame", { game: t(`miniGames.names.${GAME_NAMES[m.source]}`) })}</span>
                )}
                {m.reviewed && <span className={CHIP}>{t("mistakeJournal.reviewedChip")}</span>}
              </div>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.you")}
        title={t("mistakeJournal.title")}
        line={t("mistakeJournal.line")}
        titleRef={titleRef}
        filters={{
          label: t("mistakeJournal.typeFilter"),
          options: [
            { value: "", label: t("mistakeJournal.allTypes") },
            ...TYPES.map((type) => ({ value: type, label: typeLabel(type) })),
          ],
          value: filter.type,
          onChange: (value) => changeFilter("type", value),
        }}
      />
      <div className="flex flex-col gap-6">
        {user?.target_language === "fr" && <MistakesByPoint />}
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips
            label={t("mistakeJournal.reviewedFilter")}
            options={[
              { key: "", label: t("mistakeJournal.all") },
              { key: "false", label: t("mistakeJournal.notReviewed") },
              { key: "true", label: t("mistakeJournal.reviewed") },
            ]}
            value={filter.reviewed}
            onChange={(value) => changeFilter("reviewed", value)}
            surface="sky"
          />
          {selected.size > 0 && (
            <Button onClick={markReviewed} disabled={marking}>
              {t("mistakeJournal.markReviewed", { count: selected.size })}
            </Button>
          )}
          {/* On glass: err is gated on glass, not on the bare sky. */}
          {markFailed && (
            <p role="alert" className="glass m-0 rounded-lg px-3 py-2 text-small text-err">
              {t("mistakeJournal.markError")}
            </p>
          )}
        </div>
        {body}
      </div>
    </div>
  );
}

// Nothing was given (a skip, the time up): said in words, never struck
// through, with the right answer beside it as Correction draws it.
function NoAnswer({ right }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl bg-(--sheet-fill) px-3 py-2 text-small leading-snug text-fg">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-fg-2">{t("mistakeJournal.noAnswer")}</span>
        <ins className="font-semibold text-ok no-underline">
          <span className="sr-only">{t("chat.correction.right")} </span>
          {right}
        </ins>
      </p>
    </div>
  );
}
