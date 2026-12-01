import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, cx } from "../ui";
import { fullDate } from "../../lib/frenchDate";

// The paper's own French words, whatever the interface language.
export const NEWS_TOPICS = [
  { key: "", label: "Tous" },
  { key: "politics", label: "Politique" },
  { key: "sports", label: "Sport" },
  { key: "culture", label: "Culture" },
  { key: "economy", label: "Économie" },
  { key: "science", label: "Science" },
  { key: "tech", label: "Tech" },
  { key: "society", label: "Société" },
  { key: "environ", label: "Environnement" },
  { key: "world", label: "Monde" },
];
const TOPIC_LABEL = Object.fromEntries(NEWS_TOPICS.filter((t) => t.key).map((t) => [t.key, t.label]));

const FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--newsprint)]";

function Story({ article, lead = false }) {
  const { t } = useTranslation();
  const topic = TOPIC_LABEL[article.topic];
  return (
    <article className="min-w-0">
      <h2 className={cx("m-0 font-editorial font-normal [overflow-wrap:anywhere]", lead ? "text-[34px] leading-[1.1] md:text-[44px]" : "text-[22px] leading-[1.2]")}>
        <Link
          to={`/news/${article.id}`}
          className={cx("rounded-sm hover:underline", FOCUS, article.seen ? "text-fg-3" : "text-fg")}
        >
          {article.title}
        </Link>
      </h2>
      {lead && article.summary && (
        <p className="m-0 mt-3 text-body-lg text-fg-2">{article.summary}</p>
      )}
      <p className="m-0 mt-2 text-small text-fg-3">
        {[topic, lead && article.read_minutes ? t("news.readMinutes", { count: article.read_minutes }) : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </article>
  );
}

/**
 * The news front page, lying on the desk. `filters` is
 * { items: [{ key, label }], active, onSelect }. Children replace the
 * stories (loading, failure).
 */
export function FrontPage({ date, level, filters, articles, onGenerate, generating, children }) {
  const { t } = useTranslation();
  const [lead, ...others] = articles;
  const side = others.slice(0, 3);
  const rest = others.slice(3);

  let body;
  if (children) body = children;
  else if (!lead) body = <p className="m-0 text-body text-fg-2">{t("news.emptyArticles")}</p>;
  else {
    body = (
      <>
        <div className={cx("grid gap-6", side.length > 0 && "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-0")}>
          <div className={cx(side.length > 0 && "lg:pr-8")}>
            <Story article={lead} lead />
          </div>
          {side.length > 0 && (
            <div className="flex flex-col gap-5 border-t border-[var(--newsprint-line)] pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              {side.map((a) => <Story key={a.id} article={a} />)}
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
                <Story article={a} />
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-5xl bg-[var(--newsprint)] px-5 py-6 text-fg sm:px-8 sm:py-8">
      <header className="border-b-4 border-fg pb-3 text-center">
        <p className="m-0 font-editorial text-[38px] leading-none text-fg [overflow-wrap:anywhere] sm:text-[56px]">
          Le Journal de Lingaru
        </p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[var(--newsprint-line)] py-1 text-small text-fg-2">
        <p className="m-0">
          {fullDate(date)}
          {level ? ` · ${t("news.levelLine", { level })}` : ""}
        </p>
        <Button variant="quiet" size="sm" loading={generating} onClick={onGenerate}>
          {t("news.newArticle")}
        </Button>
      </div>
      <div role="group" aria-label={t("news.filtersLabel")} className="mb-6 flex flex-wrap gap-x-1 border-b border-[var(--newsprint-line)]">
        {filters.items.map((f) => {
          const selected = f.key === filters.active;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={selected}
              onClick={() => filters.onSelect(f.key)}
              className={cx(
                "min-h-11 cursor-pointer rounded-sm border-b-2 px-2.5 text-body",
                FOCUS,
                selected ? "border-fg font-medium text-fg" : "border-transparent text-fg-2 hover:text-fg",
              )}
            >
              {f.label}
            </button>
          );
        })}
      </div>
      {body}
    </div>
  );
}
