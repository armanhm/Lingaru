import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getFeed, generateMore } from "../api/discover";
import { useAuth } from "../contexts/AuthContext";
import DiscoverPostcard from "../components/DiscoverCard";
import { Button, PageHeader, Skeleton } from "../components/ui";

export default function Discover() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [cards, setCards] = useState(null);
  const [failed, setFailed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateFailed, setGenerateFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getFeed()
      .then((resp) => {
        if (live) setCards(resp.data.results || []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: cards !== null, titleRef, messageRef });

  const retry = () => {
    markRetry();
    setFailed(false);
    setCards(null);
    setAttempt((a) => a + 1);
  };

  const handleGenerateMore = async () => {
    setGenerating(true);
    setGenerateFailed(false);
    try {
      await generateMore();
    } catch {
      setGenerateFailed(true);
      setGenerating(false);
      return;
    }
    try {
      const resp = await getFeed();
      setCards(resp.data.results || []);
    } catch {
      setFailed(true);
    } finally {
      setGenerating(false);
    }
  };

  const markInteracted = (cardId) =>
    setCards((prev) => prev?.map((c) => (c.id === cardId ? { ...c, interacted: true } : c)));

  const generateButton = (
    <Button variant="quiet" onClick={handleGenerateMore} disabled={generating} aria-busy={generating}>
      {generating ? t("discover.generating") : t("discover.generateMore")}
    </Button>
  );

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader titleRef={titleRef} title={t("discover.pageTitle")} subtitle={t("discover.pageSubtitle")} actions={generateButton} />

      {generateFailed && (
        <p role="alert" className="m-0 mb-4 text-body text-fg">
          {t("discover.generateFailed")}
        </p>
      )}

      {failed ? (
        <div>
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
            {t("discover.error")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </div>
      ) : cards === null ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("discover.loading")}</span>
          <div aria-hidden="true" className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-36 w-full rounded-sm" />
            ))}
          </div>
        </div>
      ) : cards.length === 0 ? (
        <p className="m-0 text-body text-fg-2">{t("discover.empty")}</p>
      ) : (
        <ul aria-label={t("discover.feedLabel")} className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
          {cards.map((card) => (
            <li key={card.id} className="flex min-w-0 flex-col [&>article]:flex-1">
              <DiscoverPostcard
                card={card}
                learnedLanguage={user?.target_language || "fr"}
                onInteracted={markInteracted}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
