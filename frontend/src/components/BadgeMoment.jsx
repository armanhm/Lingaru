import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getNewBadges, markBadgesAnnounced } from "../api/gamification";
import { useAuth } from "../contexts/AuthContext";
import { TOAST_CARD, ToastClose, useToast } from "../contexts/ToastContext";
import { badgeKey, markWord } from "../lib/marks";
import { isExamPath, onNewBadges } from "../lib/newBadges";
import { tokenOwner } from "../lib/tokenOwner";
import { GLASS_FOCUS, MarkWord, cx } from "./ui";

/*
 * Tells the learner of a badge at the moment it is earned, on any page: a
 * toast with the badge's own mark, its name, and the way to the marks on the
 * Progress page. It asks the server which badges are new once at the start
 * (one earned in the Telegram bot, by a background job, or just before the
 * page closed) and then only when an answer says that there is one
 * (lib/newBadges.js), or when the last question failed and the browser is
 * online or the page visible again.
 *
 * Badges found together share one message. It waits while an exam runs and
 * while the tab is in the background, and only a message on the screen is
 * marked as announced: a badge may be told twice, never lost. From lg it
 * stands with the other toasts; below, at the top of the screen, as the answer
 * buttons of an exercise are at the bottom.
 */

const READING_MS = 8000;
const MOST_MARKS = 3;

const watchTab = (changed) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
const tabIsVisible = () => document.visibilityState !== "hidden";

// `open` is the message on the screen, `waiting` what comes after it.
function reduce({ open, waiting }, action) {
  switch (action.type) {
    case "found":
      return { open, waiting: [...waiting, ...action.badges] };
    case "show":
      return { open: waiting, waiting: [] };
    case "hold":
      return { open: [], waiting: [...open, ...waiting] };
    default: // "close"
      return { open: [], waiting };
  }
}

export default function BadgeMoment() {
  const { user } = useAuth();
  const { cardSlot, statusSlot } = useToast();
  if (user?.id == null || !cardSlot || !statusSlot) return null;
  // Keyed by the learner: nothing of the last one stays for the next.
  return <Moment key={user.id} userId={user.id} cardSlot={cardSlot} statusSlot={statusSlot} />;
}

function Moment({ userId, cardSlot, statusSlot }) {
  const { t, i18n } = useTranslation();
  const inExam = isExamPath(useLocation().pathname);
  const visible = useSyncExternalStore(watchTab, tabIsVisible);
  const [{ open, waiting }, dispatch] = useReducer(reduce, { open: [], waiting: [] });
  const announced = useRef(new Set());

  useEffect(() => {
    let live = true;
    let looking = false;
    let again = false;
    let unanswered = true;
    const found = new Set();

    const look = async () => {
      if (looking) {
        again = true;
        return;
      }
      looking = true;
      do {
        again = false;
        try {
          const { data } = await getNewBadges();
          unanswered = false;
          // Another tab may have signed someone else in: these are theirs.
          const owner = tokenOwner(localStorage.getItem("access_token"));
          if (!live || (owner !== null && owner !== String(userId))) break;
          const badges = data.badges ?? [];
          // Shown on this page already: telling the server did not work, or is on its way.
          const told = badges.filter((b) => announced.current.has(b.id));
          if (told.length > 0) announce(told);
          const fresh = badges.filter((b) => !found.has(b.id));
          fresh.forEach((b) => found.add(b.id));
          if (fresh.length > 0) dispatch({ type: "found", badges: fresh });
        } catch {
          // They stay new on the server: the next look finds them.
          unanswered = true;
        }
      } while (again && live);
      looking = false;
    };

    look();
    const stop = onNewBadges(look);
    // A look that failed is made again once for each time the connection or
    // the learner comes back, never on a timer.
    const lookAgain = () => {
      if (unanswered && tabIsVisible()) look();
    };
    const stopWatching = watchTab(lookAgain);
    window.addEventListener("online", lookAgain);
    return () => {
      live = false;
      stop();
      stopWatching();
      window.removeEventListener("online", lookAgain);
    };
  }, [userId]);

  if (inExam && open.length > 0) dispatch({ type: "hold" });
  if (!inExam && visible && open.length === 0 && waiting.length > 0) dispatch({ type: "show" });

  useEffect(() => {
    if (open.length === 0) return;
    open.forEach((b) => announced.current.add(b.id));
    announce(open);
  }, [open]);

  if (open.length === 0) return null;
  const count = open.length;
  const names = new Intl.ListFormat(i18n.language?.startsWith("fr") ? "fr" : "en-GB", { type: "conjunction" }).format(
    open.map((b) => t(`gamification.badges.${badgeKey(b)}`, { defaultValue: b.name })),
  );
  return (
    <>
      {createPortal(
        <MomentCard
          key={open[0].id}
          badges={open}
          names={names}
          running={visible}
          onClose={() => dispatch({ type: "close" })}
        />,
        cardSlot,
      )}
      {createPortal(<p>{t("gamification.newBadge.announce", { count, names })}</p>, statusSlot)}
    </>
  );
}

function announce(badges) {
  markBadgesAnnounced(badges.map((b) => b.id)).catch(() => {
    // Still new on the server: told again on another day rather than lost.
  });
}

// The time to read runs while the message can be read, and is not over while
// the pointer or the focus is on it.
function MomentCard({ badges, names, running, onClose }) {
  const { t } = useTranslation();
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const count = badges.length;

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const counting = running && !pointed && !focused;
  useEffect(() => {
    if (!counting) return undefined;
    const timer = setTimeout(() => closeRef.current(), READING_MS);
    return () => clearTimeout(timer);
  }, [counting]);

  return (
    <div
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cx(
        TOAST_CARD,
        "max-lg:fixed max-lg:right-3 max-lg:top-[calc(0.75rem+env(safe-area-inset-top))] max-sm:left-3 max-sm:max-w-none",
      )}
    >
      <Link
        to="/progress#progress-marks"
        onClick={onClose}
        className={cx("flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg", GLASS_FOCUS)}
      >
        <span className="flex shrink-0 -space-x-2">
          {badges.slice(0, MOST_MARKS).map((b, i) => (
            // A phone has room for one mark beside the names.
            <MarkWord key={b.id} word={markWord(b)} className={cx("block size-11", i > 0 && "max-sm:hidden")} />
          ))}
        </span>
        <span className="min-w-0 flex-1 text-small text-fg-2">
          <span className="block font-semibold text-fg [overflow-wrap:anywhere]">{names}</span>{" "}
          {t("gamification.newBadge.line", { count })}{" "}
          <span className="text-accent-strong underline underline-offset-4">
            {t("gamification.newBadge.see", { count })}
          </span>
        </span>
      </Link>
      <ToastClose onClick={onClose} />
    </div>
  );
}
