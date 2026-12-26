import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getNews, generateNews } from "../api/news";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";
import { FrontPage } from "../components/news/FrontPage";
import { NEWS_TOPICS } from "../components/news/topics";

// The topic chips keep the paper's own French words, whatever the interface
// language.
const TOPIC_OPTIONS = NEWS_TOPICS.map((topic) => ({ value: topic.key, label: topic.label, lang: "fr" }));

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
    load(topic);
  }, [topic, load]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: articles !== null, titleRef, messageRef });

  const retry = () => {
    markRetry();
    setFailed(false);
    setArticles(null);
    load(topic);
  };

  // Another topic starts clean: no list and no failure left from the last one.
  const chooseTopic = (key) => {
    if (key === topic) return;
    setFailed(false);
    setArticles(null);
    setTopic(key);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await generateNews(topic || undefined);
      showToast(t("news.generated", { count: res?.data?.generated ?? 1 }), "success");
      setFailed(false);
      load(topic);
    } catch (err) {
      // 503: the sources had nothing new (news is RSS only). Anything else is
      // a plain failure.
      const noneNew = err?.response?.status === 503;
      showToast(t(noneNew ? "news.generateFailed" : "news.generateError"), "error");
    } finally {
      setGenerating(false);
    }
  };

  let status = null;
  if (failed) {
    status = <PageState kind="error" on="panel" message={t("news.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (articles === null) {
    status = <PageState kind="loading" on="panel" message={t("news.loading")} />;
  } else if (articles.length === 0) {
    status = <PageState kind="empty" on="panel" message={t("news.emptyArticles")} />;
  }

  const level = user?.target_level;

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.read")}
        title={t("news.pageTitle")}
        line={level ? t("news.levelLine", { level }) : ""}
        filters={{ options: TOPIC_OPTIONS, value: topic, onChange: chooseTopic, label: t("news.filtersLabel") }}
        titleRef={titleRef}
      />
      <FrontPage
        date={new Date()}
        articles={articles ?? []}
        lang={user?.target_language || "fr"}
        onGenerate={handleGenerate}
        generating={generating}
      >
        {status}
      </FrontPage>
    </div>
  );
}
