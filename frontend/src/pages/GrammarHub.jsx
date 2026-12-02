import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getGrammarHub } from "../api/grammar";
import { useAuth } from "../contexts/AuthContext";
import { coverColor } from "../lib/coverColor";
import { isAvailable } from "../lib/featureAvailability";
import { ComingSoonBadge } from "../components/ui/ComingSoonBadge";
import { Button, Label, NotebookCover, PageHeader, Shelf, Skeleton } from "../components/ui";

const CAPTION = { not_started: "new", mastered: "refresh" };
const LINK =
  "inline-flex min-h-11 items-center rounded-sm text-accent-strong underline underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

export default function GrammarHub() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [hub, setHub] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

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

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: hub !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setHub(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const available = isAvailable("grammar_booster", user?.target_language);
  const categories = hub?.categories || [];
  const recommended = hub?.recommended_topic;

  let body;
  if (failed) {
    body = (
      <div>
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
        <div aria-hidden="true" className="space-y-6">
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-6 w-2/3 rounded-sm" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="aspect-[3/4] w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <ComingSoonBadge available={available}>
          <Label
            items={[
              { caption: t("grammar.topicsCaption"), value: hub.total_topics ?? 0 },
              { caption: t("grammar.masteredCaption"), value: hub.total_mastered ?? 0 },
              { caption: t("grammar.dueCaption"), value: hub.due_for_review ?? 0 },
            ]}
          />
          {recommended && (
            <p className="mb-0 mt-6 flex flex-wrap items-baseline gap-x-2 text-body text-fg-2">
              <span>{t(`grammar.recommended.${CAPTION[recommended.status] || "continue"}`)}</span>
              <span className="font-editorial text-h4 text-fg">{recommended.title}</span>
              <Link
                to={`/grammar/topics/${recommended.slug}`}
                aria-label={t("grammar.openTopic", { title: recommended.title })}
                className={LINK}
              >
                {t("grammar.open")}
              </Link>
            </p>
          )}
          <div className="mt-2">
            <Link to="/grammar/library" className={LINK}>
              {t("grammar.browseAll")}
            </Link>
          </div>
        </ComingSoonBadge>
        {available && (
          <div className="mt-6">
            {categories.length === 0 ? (
              <p className="text-body text-fg-2">{t("grammar.noCategories")}</p>
            ) : (
              <Shelf label={t("grammar.shelfLabel")}>
                {categories.map((c) => (
                  <NotebookCover
                    key={c.id}
                    to={`/grammar/library?category=${c.slug}`}
                    title={c.name}
                    meta={t("grammar.topics", { count: c.topic_count })}
                    done={c.mastered_count}
                    total={c.topic_count}
                    colorKey={coverColor(c.id)}
                    unit="topics"
                  />
                ))}
              </Shelf>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader titleRef={titleRef} title={t("grammar.title")} subtitle={t("grammar.description")} />
      {body}
    </div>
  );
}
