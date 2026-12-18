import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { listMyNotes } from "../api/myNotes";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { Button, FilterChips, Input } from "../components/ui";
import { PlusIcon } from "../components/icons";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";
import NoteCard from "../components/notes/NoteCard";

/*
 * My notes, at /my-notes: a library page on the sky. The header's chips
 * filter by kind (the chosen kind chosen again clears it). Under it, the
 * tools: the search (asked 300 ms after the last key), Favorites, the
 * language (the learner's own first) and New session; then the tags of the
 * notes shown, when they have any; then the notes, each a glass card that
 * opens its editor. The cards of a row share its height; each row keeps its
 * own, since a long list of personal notes varies a lot.
 */

const KINDS = ["grammar", "dialog", "vocabulary", "listening", "writing", "reading", "freeform"];

const FAVORITE = "favorite";

export default function MyNotes() {
  const { user } = useAuth();
  const { t } = useTranslation();

  const defaultLanguage = user?.target_language === "en" ? "en" : "fr";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [language, setLanguage] = useState(defaultLanguage);
  const [kind, setKind] = useState(null);
  const [tag, setTag] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // The last answer and the request it answers: while a newer request is
  // out, the page is loading (the tags of the last answer stay meanwhile).
  const [result, setResult] = useState({ key: null, status: "loading", notes: [] });
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  const debounceRef = useRef(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(debounceRef.current);
  }, [searchInput]);

  const params = useMemo(() => {
    const p = {};
    if (debouncedSearch) p.q = debouncedSearch;
    if (favoritesOnly) p.favorite = 1;
    if (language) p.language = language;
    if (kind) p.kind = kind;
    if (tag) p.tag = tag;
    return p;
  }, [debouncedSearch, favoritesOnly, language, kind, tag]);
  const requestKey = `${JSON.stringify(params)}#${attempt}`;

  // Each filter change and Retry asks again; an answer that arrives after a
  // newer request is dropped.
  useEffect(() => {
    let live = true;
    listMyNotes(params)
      .then((res) => {
        const notes = Array.isArray(res.data) ? res.data : res.data?.results || [];
        if (live) setResult({ key: requestKey, status: "ready", notes });
      })
      .catch(() => {
        if (live) setResult({ key: requestKey, status: "error", notes: [] });
      });
    return () => {
      live = false;
    };
  }, [params, requestKey]);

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

  const allTags = useMemo(() => {
    const set = new Set();
    result.notes.forEach((n) => (n.tags || []).forEach((tg) => set.add(tg)));
    return Array.from(set).sort();
  }, [result.notes]);

  // The learner's own language is where the page starts, not a filter.
  const filtered =
    Boolean(debouncedSearch || favoritesOnly || kind || tag) || (language !== defaultLanguage && language !== "all");

  const newSession = (
    <Button asChild>
      <Link to="/my-notes/new">
        <PlusIcon mono size={16} />
        {t("myNotes.newSession")}
      </Link>
    </Button>
  );

  let body;
  if (status === "error") {
    body = <PageState kind="error" message={t("myNotes.listError")} onRetry={retry} messageRef={messageRef} />;
  } else if (status === "loading") {
    body = <PageState kind="loading" message={t("myNotes.loading")} />;
  } else if (result.notes.length === 0) {
    body = filtered ? (
      <PageState kind="empty" message={t("myNotes.emptyFiltered")} />
    ) : (
      <PageState kind="empty" message={t("myNotes.emptyTitle")} action={newSession} />
    );
  } else {
    body = (
      <ul
        role="list"
        aria-label={t("myNotes.listLabel")}
        className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3"
      >
        {result.notes.map((note) => (
          <li key={note.id} className="min-w-0">
            <NoteCard note={note} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.you")}
        title={t("myNotes.pageTitle")}
        line={t("myNotes.pageSubtitle")}
        titleRef={titleRef}
        filters={{
          label: t("myNotes.kindLabel"),
          options: [
            { value: "", label: t("myNotes.kindAll") },
            ...KINDS.map((k) => ({ value: k, label: t(`myNotes.kinds.${k}`) })),
          ],
          value: kind ?? "",
          onChange: (value) => setKind((current) => (value === "" || value === current ? null : value)),
        }}
      />
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-48 flex-1">
              <Input
                variant="glass"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("myNotes.searchPlaceholder")}
                aria-label={t("myNotes.searchPlaceholder")}
              />
            </div>
            <FilterChips
              label={t("myNotes.favoritesLabel")}
              options={[{ key: FAVORITE, label: t("myNotes.favoritesOnly") }]}
              value={favoritesOnly ? [FAVORITE] : []}
              onChange={() => setFavoritesOnly((v) => !v)}
              surface="sky"
            />
            <FilterChips
              label={t("myNotes.languageLabel")}
              options={[
                { key: "fr", label: "FR" },
                { key: "en", label: "EN" },
                { key: "all", label: t("myNotes.languageAll") },
              ]}
              value={language}
              onChange={setLanguage}
              surface="sky"
            />
            {newSession}
          </div>
          {allTags.length > 0 && (
            <FilterChips
              label={t("myNotes.tagsLabel")}
              options={allTags.map((tg) => ({ key: tg, label: `#${tg}` }))}
              value={tag}
              onChange={(value) => setTag((current) => (current === value ? null : value))}
              surface="sky"
            />
          )}
        </div>
        {body}
      </div>
    </div>
  );
}
