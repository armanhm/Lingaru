import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getGrammarHub, getGrammarTopics } from "../api/grammar";
import { useAuth } from "../contexts/AuthContext";
import { isAvailable } from "../lib/featureAvailability";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { Button } from "../components/ui";
import {
  ContinueCard,
  LIBRARY_PAGE,
  LIBRARY_SKY_LINK,
  LibraryHeader,
  StatCard,
  Tile,
  TileGrid,
} from "../components/patterns/library";

const CAPTION = { not_started: "new", mastered: "refresh" };
const ALL = "";

/*
 * Grammar, the Library pilot, on the sky. The hub's numbers become the
 * header's totals, the recommended topic the continue card and the topics
 * due the stat card; the categories are chips over a grid of every topic,
 * each with its mastery (0 to 100 from the API, shown as 0..1).
 */
export default function GrammarHub() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [hub, setHub] = useState(null);
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [topicsFailed, setTopicsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [topicsAttempt, setTopicsAttempt] = useState(0);
  const [category, setCategory] = useState(ALL);
  const messageRef = useRef(null);
  const titleRef = useRef(null);
  const topicsRef = useRef(null);
  const topicsMessageRef = useRef(null);

  const available = isAvailable("grammar_booster", user?.target_language);

  // The hub and the topics load side by side. Without the hub the page has
  // nothing to show (one error for the page); without the topics it keeps
  // its totals and cards, and the tiles' place says so with its own Retry.
  useEffect(() => {
    let live = true;
    getGrammarHub()
      .then((res) => {
        if (live) setHub(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  useEffect(() => {
    let live = true;
    // The topics only matter where grammar is available: a learner of English
    // sees the coming-soon numbers and no tiles, as before (no call).
    if (!available) return undefined;
    getGrammarTopics()
      .then((res) => {
        if (live) setTopics(res.data || []);
      })
      .catch(() => {
        if (live) setTopicsFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt, topicsAttempt, available]);

  // After Retry, focus goes to the title (success) or the message (failure);
  // after the tiles' own Retry, to the tiles or their message.
  const markRetry = useRetryFocus({ failed, ready: hub !== null, titleRef, messageRef });
  const markTopicsRetry = useRetryFocus({
    failed: topicsFailed,
    ready: topics !== null,
    titleRef: topicsRef,
    messageRef: topicsMessageRef,
  });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setHub(null);
    setTopicsFailed(false);
    setTopics(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const retryTopics = useCallback(() => {
    markTopicsRetry();
    setTopicsFailed(false);
    setTopics(null);
    setTopicsAttempt((a) => a + 1);
  }, [markTopicsRetry]);

  const categories = hub?.categories || [];
  const recommended = hub?.recommended_topic;
  const chosen = categories.find((c) => c.slug === category);
  const all = topics || [];
  const shown = chosen ? all.filter((tp) => tp.category_slug === chosen.slug) : all;
  const filters =
    hub && available && categories.length > 0 && all.length > 0
      ? {
          label: t("grammar.categoriesLabel"),
          // Each category keeps its "N of M mastered", as the old covers had it.
          options: [
            { value: ALL, label: t("grammar.library.all") },
            ...categories.map((c) => ({
              value: c.slug,
              label: c.name,
              meta: `${c.mastered_count ?? 0}/${c.topic_count ?? 0}`,
              name: t("grammar.categoryMastered", {
                name: c.name,
                count: c.mastered_count ?? 0,
                total: c.topic_count ?? 0,
              }),
            })),
          ],
          value: chosen ? chosen.slug : ALL,
          onChange: setCategory,
        }
      : undefined;

  let body;
  if (failed) {
    body = (
      <div className="glass rounded-panel px-5 py-5 sm:px-6">
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
          {t("grammar.error")}
        </p>
        <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
      </div>
    );
  } else if (hub === null) {
    body = (
      <div role="status" aria-live="polite">
        <span className="sr-only">{t("grammar.loading")}</span>
        <div aria-hidden="true" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
            <div className="glass h-32 animate-pulse rounded-panel motion-reduce:animate-none" />
            <div className="glass h-32 animate-pulse rounded-panel motion-reduce:animate-none" />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="glass h-28 animate-pulse rounded-lg motion-reduce:animate-none" />
            ))}
          </div>
        </div>
      </div>
    );
  } else {
    const started = recommended && recommended.status !== "not_started";
    const percent = Math.round(recommended?.mastery || 0);
    const cards = recommended && (
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
        <ContinueCard
          label={t(`grammar.recommended.${CAPTION[recommended.status] || "continue"}`)}
          title={recommended.title}
          line={started ? t("grammar.library.percent", { percent }) : t("grammar.topic.notStarted")}
          progress={started ? (recommended.mastery || 0) / 100 : undefined}
          to={`/grammar/topics/${recommended.slug}`}
        />
        <StatCard label={t("grammar.dueCaption")} value={t("grammar.topics", { count: hub.due_for_review ?? 0 })} />
      </div>
    );
    const library = (
      <div>
        {chosen ? (
          <Link to={`/grammar/library?category=${chosen.slug}`} className={LIBRARY_SKY_LINK}>
            {t("grammar.browseCategory", { name: chosen.name })}
          </Link>
        ) : (
          <Link to="/grammar/library" className={LIBRARY_SKY_LINK}>
            {t("grammar.browseAll")}
          </Link>
        )}
      </div>
    );
    let tiles;
    if (topicsFailed) {
      tiles = (
        <div className="glass rounded-panel px-5 py-5 sm:px-6">
          <p ref={topicsMessageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
            {t("grammar.library.error")}
          </p>
          <Button variant="secondary" onClick={retryTopics}>{t("common.retry")}</Button>
        </div>
      );
    } else if (topics === null) {
      tiles = (
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("grammar.library.loading")}</span>
          <div aria-hidden="true" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="glass h-28 animate-pulse rounded-lg motion-reduce:animate-none" />
            ))}
          </div>
        </div>
      );
    } else if (categories.length === 0 || all.length === 0 || shown.length === 0) {
      tiles = (
        <p className="glass m-0 rounded-panel px-5 py-5 text-body text-fg sm:px-6">
          {shown.length === 0 && all.length > 0 && categories.length > 0
            ? t("grammar.library.empty")
            : t("grammar.noCategories")}
        </p>
      );
    } else {
      tiles = (
        <TileGrid label={t("grammar.topicsLabel")}>
          {shown.map((tp) => (
            <Tile
              key={tp.id}
              title={tp.title}
              status={t(`grammar.status.${tp.status}`)}
              progress={(tp.mastery || 0) / 100}
              to={`/grammar/topics/${tp.slug}`}
            />
          ))}
        </TileGrid>
      );
    }
    body = available ? (
      <div className="space-y-6">
        {cards}
        <div ref={topicsRef} tabIndex={-1} className="focus:outline-hidden">
          {tiles}
        </div>
        {library}
      </div>
    ) : (
      // A learner of English: the numbers and the way to the library, dimmed
      // under "Coming soon", and no topics, as before.
      <ComingSoonBadge available={false}>
        <div className="space-y-6">
          {cards}
          {library}
        </div>
      </ComingSoonBadge>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.practice")}
        title={t("grammar.title")}
        line={hub ? t("grammar.masteredLine", { count: hub.total_mastered ?? 0, total: hub.total_topics ?? 0 }) : ""}
        filters={filters}
        titleRef={titleRef}
      />
      {body}
    </div>
  );
}
