import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getNews, generateNews } from "../api/news";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { Button } from "../components/ui";
import { FrontPage, NEWS_TOPICS } from "../components/news/FrontPage";

export default function News() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [topic, setTopic] = useState("");
  const [articles, setArticles] = useState(null);
  const [failed, setFailed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const messageRef = useRef(null);
  const titleRef = useRef(null);
  // Only the newest request may set the list: a slower earlier answer (another
  // topic) must not overwrite it.
  const latest = useRef(0);

  const load = useCallback((key) => {
    const id = ++latest.current;
    setFailed(false);
    return getNews({ topic: key })
      .then((res) => {
        if (id !== latest.current) return;
        // /api/news/ wraps the page in { articles, topics }
        const payload = res.data?.results ?? res.data ?? {};
        const list = payload.articles ?? payload.results ?? [];
        setArticles(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (id === latest.current) setFailed(true);
      });
  }, []);

  useEffect(() => {
    setArticles(null);
    load(topic);
  }, [topic, load]);

  // After Retry, focus goes to the masthead (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: articles !== null, titleRef, messageRef });

  const retry = () => {
    markRetry();
    setArticles(null);
    load(topic);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await generateNews(topic || undefined);
      showToast(t("news.generated", { count: res?.data?.generated ?? 1 }), "success");
      load(topic);
    } catch {
      showToast(t("news.generateFailed"), "error");
    } finally {
      setGenerating(false);
    }
  };

  let status = null;
  if (failed) {
    status = (
      <div>
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-body text-fg focus:outline-hidden">
          {t("news.error")}
        </p>
        <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
      </div>
    );
  } else if (articles === null) {
    status = (
      <p role="status" aria-live="polite" className="m-0 text-body text-fg-2">
        {t("news.loading")}
      </p>
    );
  }

  return (
    <FrontPage
      date={new Date()}
      level={user?.target_level}
      filters={{ items: NEWS_TOPICS, active: topic, onSelect: setTopic }}
      articles={articles ?? []}
      onGenerate={handleGenerate}
      generating={generating}
      titleRef={titleRef}
    >
      {status}
    </FrontPage>
  );
}
