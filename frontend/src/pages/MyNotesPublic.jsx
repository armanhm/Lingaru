import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getPublicMyNote } from "../api/myNotes";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { ReadingMarkdown, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { READING_FOCUS, ReadingMeta, ReadingSheet } from "../components/patterns/reading";

/*
 * A note a learner shared, at /my-notes/public/:id: a reading sheet on the
 * sky. The meta (its kind, "Shared", who shared it), the title, its tags,
 * then the note itself. Back steps back through history when there is some,
 * else goes to My notes. A note that is not shared (or is gone) is one line
 * with a way back, never a Retry that cannot help; any other failure is an
 * alert with Retry.
 */

const LINK = cx("text-accent-strong underline", READING_FOCUS);

const CHIP = "rounded-full border border-line px-2.5 py-0.5 text-small leading-normal text-fg-2";

export default function MyNotesPublic() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  // The last answer and the request it answers: while a newer one is out,
  // the page is loading.
  const [result, setResult] = useState({ key: null, status: "loading", note: null });
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const requestKey = `${id}#${attempt}`;

  useEffect(() => {
    let live = true;
    getPublicMyNote(id)
      .then((res) => {
        if (live) setResult({ key: requestKey, status: res.data ? "ready" : "missing", note: res.data || null });
      })
      .catch((err) => {
        if (live) setResult({ key: requestKey, status: err?.response?.status === 404 ? "missing" : "error", note: null });
      });
    return () => {
      live = false;
    };
  }, [id, requestKey]);

  const status = result.key === requestKey ? result.status : "loading";

  const markRetry = useRetryFocus({
    failed: status === "error",
    ready: status === "ready",
    titleRef,
    messageRef,
  });

  const retry = useCallback(() => {
    markRetry();
    setAttempt((a) => a + 1);
  }, [markRetry]);

  // A plain click with a page of the app before this one steps back;
  // otherwise (a new tab, a modified click, the app's first page) the link
  // goes to My notes. The router's first location has the key "default";
  // window.history.length would also count other sites' pages.
  const onBack = (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (location.key !== "default") {
      e.preventDefault();
      navigate(-1);
    }
  };
  const back = { to: "/my-notes", label: t("common.back"), onClick: onBack };

  if (status === "loading") {
    return (
      <ReadingSheet back={back}>
        <PageState kind="loading" on="panel" message={t("myNotes.public.loading")} />
      </ReadingSheet>
    );
  }

  if (status === "missing") {
    return (
      <ReadingSheet back={back}>
        <PageState
          kind="empty"
          on="panel"
          message={t("myNotes.public.missing")}
          action={
            <Link to="/my-notes" className={LINK}>
              {t("myNotes.public.backToList")}
            </Link>
          }
        />
      </ReadingSheet>
    );
  }

  if (status === "error") {
    return (
      <ReadingSheet back={back}>
        <PageState kind="error" on="panel" message={t("myNotes.loadError")} onRetry={retry} messageRef={messageRef} />
      </ReadingSheet>
    );
  }

  const note = result.note;
  const tags = note.tags || [];
  const kind = t(`myNotes.kinds.${note.kind}`, { defaultValue: t("myNotes.kinds.freeform") });

  return (
    <ReadingSheet
      back={back}
      meta={
        <ReadingMeta chips={[kind, t("myNotes.sharedBadge")]}>
          {note.owner_username ? t("myNotes.public.sharedBy", { name: note.owner_username }) : null}
        </ReadingMeta>
      }
      title={note.title || t("myNotes.untitled")}
      titleRef={titleRef}
    >
      {tags.length > 0 && (
        <ul
          role="list"
          aria-label={t("myNotes.public.tagsLabel")}
          className="m-0 mb-5 flex list-none flex-wrap gap-2 p-0"
        >
          {tags.map((tag) => (
            <li key={tag} className={cx(CHIP, "max-w-full [overflow-wrap:anywhere]")}>
              #{tag}
            </li>
          ))}
        </ul>
      )}
      <div className="break-words">
        <ReadingMarkdown demoteHeadings>{note.body_markdown || ""}</ReadingMarkdown>
      </div>
      {!user && (
        <p className="m-0 mt-8 text-small">
          <Link to="/register" className={LINK}>
            {t("myNotes.public.signUp")}
          </Link>
        </p>
      )}
    </ReadingSheet>
  );
}
