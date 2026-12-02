import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getToday } from "../../api/core";
import { useAuth } from "../../contexts/AuthContext";
import { Button } from "../ui";

/*
 * The dashboard's block for today's session: how long it takes, what the
 * article is, the weather, how many mistakes come back, and one Start link.
 * French learners only; it renders nothing for learners of English, while
 * loading, and when the session could not be loaded.
 */
export default function TodayWidget() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const learnsEnglish = (user?.target_language || "fr") === "en";
  const [session, setSession] = useState(null);

  useEffect(() => {
    if (learnsEnglish) return undefined;
    let live = true;
    getToday()
      .then((res) => {
        if (live) setSession(res.data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [learnsEnglish]);

  if (learnsEnglish || !session) return null;

  const { article, weather, answered, total, score, returning_mistakes: returning } = session;
  const done = total > 0 && answered >= total;
  const condition = weather ? t(`today.conditions.${weather.condition}`, { defaultValue: weather.condition }) : null;

  return (
    <section
      aria-labelledby="today-widget-title"
      className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-line bg-sheet p-4"
    >
      <div className="min-w-0">
        <p className="m-0 flex flex-wrap items-baseline gap-x-3">
          <span id="today-widget-title" lang="fr" className="font-editorial text-[22px] leading-[1.3] text-fg">
            {t("today.title")}
          </span>
          <span className="text-small text-fg-2">{t("today.minutes", { count: session.minutes })}</span>
        </p>
        {article && (
          <p className="m-0 text-body text-fg">
            <span lang="fr">{article.title}</span>
            {condition && (
              <>
                <span aria-hidden="true" className="text-fg-3">{" · "}</span>
                <span className="text-fg-2">{condition}</span>
              </>
            )}
          </p>
        )}
        {!article && condition && <p className="m-0 text-body text-fg-2">{condition}</p>}
        {returning > 0 && <p className="m-0 text-small text-fg-2">{t("today.comeBack", { count: returning })}</p>}
        {answered > 0 && (
          <p className="m-0 text-small text-pen">
            {done
              ? t("today.scoreLine", { answered, total, count: score })
              : t("today.answeredOf", { answered, total, count: total })}
          </p>
        )}
      </div>
      <Button asChild variant="secondary">
        <Link to="/today">{t("today.start")}</Link>
      </Button>
    </section>
  );
}
