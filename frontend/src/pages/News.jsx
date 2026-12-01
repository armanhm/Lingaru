import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getNews, generateNews } from "../api/news";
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
  const retrying = useRef(false);

  const load = useCallback((key) => {
    setFailed(false);
    return getNews({ topic: key })
      .then((res) => {
        // /api/news/ wraps the page in { articles, topics }
        const payload = res.data?.results ?? res.data ?? {};
        const list = payload.articles ?? payload.results ?? [];
        setArticles(Array.isArray(list) ? list : []);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    setArticles(null);
    load(topic);
  }, [topic, load]);

  // After Retry fails again, focus returns to the message.
  useEffect(() => {
    if (failed && retrying.current) {
      messageRef.current?.focus();
      retrying.current = false;
    }
  }, [failed]);

  const retry = () => {
    retrying.current = true;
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
    >
      {status}
    </FrontPage>
  );
}
