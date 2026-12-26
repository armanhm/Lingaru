import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getGrammarTopics } from "../api/grammar";
import { useAuth } from "../contexts/AuthContext";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LIBRARY_SKY_LINK, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const STATUSES = ["not_started", "learning", "practiced", "mastered"];

/*
 * Every grammar topic, a library on the sky: the category, level and
 * mastery are three chip rows under the title, the topics a grid of tiles,
 * each with its level, its mastery in words and its bar (0 to 100 from the
 * API, shown as 0..1). The category and level live in the address and are
 * asked of the API; the mastery filters in the browser.
 */
export default function GrammarLibrary() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const lang = user?.target_language === "en" ? "en" : "fr"; // of the titles and categories
  const [params, setParams] = useSearchParams();
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  // Categories seen so far, so choosing one does not remove the others.
  const [known, setKnown] = useState({});
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  const category = params.get("category") || "";
  const level = params.get("level") || "";

  useEffect(() => {
    let live = true;
    getGrammarTopics({ category: category || undefined, level: level || undefined })
      .then((res) => {
        if (!live) return;
        setTopics(res.data);
        setKnown((prev) => {
          const next = { ...prev };
          res.data.forEach((tp) => {
            next[tp.category_slug] = tp.category_name;
          });
          return next;
        });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [category, level, attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: topics !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setTopics(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const visible = useMemo(
    () => (topics || []).filter((tp) => statusFilter === "all" || tp.status === statusFilter),
    [topics, statusFilter],
  );

  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };

  const all = t("grammar.library.all");
  const ready = !failed && topics !== null;

  let filters;
  let moreFilters;
  if (ready) {
    const categories = Object.entries(known);
    // A category from the address that no topic has shown yet keeps its slug.
    if (category && !known[category]) categories.push([category, category]);
    filters = {
      label: t("grammar.library.category"),
      options: [
        { value: "", label: t("grammar.library.allCategories") },
        ...categories.map(([slug, name]) => ({ value: slug, label: name, lang })),
      ],
      value: category,
      onChange: (slug) => setParam("category", slug),
    };
    moreFilters = [
      {
        label: t("grammar.library.levelsLabel"),
        options: [{ value: "", label: all }, ...LEVELS.map((l) => ({ value: l, label: l }))],
        value: level,
        onChange: (l) => setParam("level", l),
      },
      {
        label: t("grammar.library.statusLabel"),
        options: [{ value: "all", label: all }, ...STATUSES.map((s) => ({ value: s, label: t(`grammar.status.${s}`) }))],
        value: statusFilter,
        onChange: setStatusFilter,
      },
    ];
  }

  const statusOf = (topic) => {
    const percent = Math.round(topic.mastery || 0);
    let mastery;
    if (topic.status === "mastered") mastery = t("grammar.library.mastered");
    else if (percent > 0) mastery = t("grammar.library.percent", { percent });
    // At 0% a topic already begun keeps its status word, as the Mastery filter has it.
    else if (STATUSES.includes(topic.status)) mastery = t(`grammar.status.${topic.status}`);
    else mastery = t("grammar.status.not_started");
    return [topic.cefr_level, mastery].filter(Boolean).join(" · ");
  };

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("grammar.library.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (topics === null) {
    body = <PageState kind="loading" message={t("grammar.library.loading")} />;
  } else if (visible.length === 0) {
    body = <PageState kind="empty" message={t("grammar.library.empty")} />;
  } else {
    body = (
      <TileGrid label={t("grammar.library.listLabel")}>
        {visible.map((topic) => (
          <Tile
            key={topic.id}
            title={<span lang={lang}>{topic.title}</span>}
            status={statusOf(topic)}
            progress={(topic.mastery || 0) / 100}
            to={`/grammar/topics/${topic.slug}`}
          />
        ))}
      </TileGrid>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={
          <Link to="/grammar" className={LIBRARY_SKY_LINK}>
            {t("grammar.back")}
          </Link>
        }
        title={t("grammar.library.title")}
        line={t("grammar.library.description")}
        filters={filters}
        moreFilters={moreFilters}
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}
