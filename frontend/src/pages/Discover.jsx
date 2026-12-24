import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getFeed, generateMore } from "../api/discover";
import { useAuth } from "../contexts/AuthContext";
import DiscoverPostcard from "../components/DiscoverCard";
import { Button } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";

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
    // Busy, the button is aria-disabled (it keeps focus), so a press lands here.
    if (generating) return;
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

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("discover.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (cards === null) {
    body = <PageState kind="loading" message={t("discover.loading")} />;
  } else if (cards.length === 0) {
    body = <PageState kind="empty" message={t("discover.empty")} />;
  } else {
    // A long list of postcards that vary a lot: the cards of a row share its
    // height (the grid stretches them), rows keep their own.
    body = (
      <ul role="list" aria-label={t("discover.feedLabel")} className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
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
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.read")}
        title={t("discover.pageTitle")}
        line={t("discover.pageSubtitle")}
        titleRef={titleRef}
      />
      <div className="mb-6 flex">
        <Button
          variant="secondary"
          onClick={handleGenerateMore}
          aria-disabled={generating || undefined}
          aria-busy={generating || undefined}
        >
          {generating ? t("discover.generating") : t("discover.generateMore")}
        </Button>
      </div>
      {generateFailed && <PageState kind="error" message={t("discover.generateFailed")} className="mb-6" />}
      {body}
    </div>
  );
}
