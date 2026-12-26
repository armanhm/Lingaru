import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, cx } from "../ui";
import { PageState } from "../patterns";
import { fullDate } from "../../lib/frenchDate";
import { frenchSpaces } from "../../lib/text";
import { NEWS_TOPICS } from "./topics";

const TOPIC_LABEL = Object.fromEntries(NEWS_TOPICS.filter((t) => t.key).map((t) => [t.key, t.label]));

const FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--newsprint)]";

function Story({ article, lang, lead = false }) {
  const { t } = useTranslation();
  const topic = TOPIC_LABEL[article.topic];
  const summaryLang = lang === "en" ? "fr" : "en";
  const minutes = lead && article.read_minutes ? t("news.readMinutes", { count: article.read_minutes }) : null;
  return (
    <article className="min-w-0">
      <h2 className={cx("m-0 font-editorial font-normal [overflow-wrap:anywhere]", lead ? "text-[34px] leading-[1.1] md:text-[44px]" : "text-[22px] leading-[1.2]")}>
        <Link
          to={`/news/${article.id}`}
          className={cx("rounded-sm hover:underline", FOCUS, article.seen ? "text-fg-3" : "text-fg")}
        >
          <span lang={lang}>{frenchSpaces(article.title, lang)}</span>
          {article.seen && (
            <>
              {" "}
              <span className="sr-only">{t("news.read")}</span>
            </>
          )}
        </Link>
      </h2>
      {lead && article.summary && (
        <p lang={summaryLang} className="m-0 mt-3 text-body-lg text-fg-2">{frenchSpaces(article.summary, summaryLang)}</p>
      )}
      <p className="m-0 mt-2 text-small text-fg-3">
        {topic && <span lang="fr">{topic}</span>}
        {[minutes, article.is_magazine && t("news.magazine")].filter(Boolean).map((part, i) => (
          <span key={part}>
            {(topic || i > 0) && " · "}
            {part}
          </span>
        ))}
      </p>
      {article.in_today_session && (
        <p className="m-0 mt-1 text-small">
          <Link to="/today/session#today-read" lang="fr" className={cx("rounded-sm font-editorial italic text-pen underline decoration-pen/60 underline-offset-2", FOCUS)}>
            dans ta séance du jour
          </Link>
        </p>
      )}
    </article>
  );
}

/**
 * The news front page, a sheet of newsprint lying on the sky (the Library
 * page's header above it holds the page's h1 and the topic chips). It keeps
 * the paper's masthead (a large French line, not a heading), the French
 * date, "New article", then the stories as h2s: the lead, up to three beside
 * it and the rest below. A magazine article (written by AI, not news) says
 * "Background" after its topic. Children replace the stories (the page's loading,
 * error and empty states). `lang` is the articles' language, the one being
 * learned: their titles are in it, their summaries in the other one.
 */
export function FrontPage({ date, articles, lang = "fr", onGenerate, generating, children }) {
  const { t } = useTranslation();
  const [lead, ...others] = articles;
  const side = others.slice(0, 3);
  const rest = others.slice(3);

  let body;
  if (children) body = children;
  else if (!lead) body = <PageState kind="empty" on="panel" message={t("news.emptyArticles")} />;
  else {
    body = (
      <>
        <div className={cx("grid gap-6", side.length > 0 && "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-0")}>
          <div className={cx(side.length > 0 && "lg:pr-8")}>
            <Story article={lead} lang={lang} lead />
          </div>
          {side.length > 0 && (
            <div className="flex flex-col gap-5 border-t border-[var(--newsprint-line)] pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              {side.map((a) => <Story key={a.id} article={a} lang={lang} />)}
            </div>
          )}
        </div>
        {rest.length > 0 && (
          <div className="mt-8 grid border-t border-[var(--newsprint-line)] pt-6 sm:grid-cols-2">
            {rest.map((a, i) => (
              <div
                key={a.id}
                className={cx(
                  "py-3",
                  i % 2 === 0 ? "sm:pr-6" : "sm:border-l sm:border-[var(--newsprint-line)] sm:pl-6",
                )}
              >
                <Story article={a} lang={lang} />
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      data-front-page=""
      className="min-w-0 rounded-panel border border-(--glass-edge) bg-[var(--newsprint)] px-5 py-6 text-fg sm:px-8 sm:py-8"
    >
      <div className="border-b-4 border-fg pb-3 text-center">
        <p lang="fr" className="m-0 font-editorial text-[38px] font-normal leading-none text-fg [overflow-wrap:anywhere] sm:text-[56px]">
          Le Journal de Lingaru
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[var(--newsprint-line)] py-1 text-small text-fg-2">
        <p className="m-0">
          <span lang="fr">{fullDate(date)}</span>
        </p>
        <Button variant="quiet" size="sm" loading={generating} onClick={onGenerate}>
          {t("news.newArticle")}
        </Button>
      </div>
      <div className="mt-6">{body}</div>
    </div>
  );
}
