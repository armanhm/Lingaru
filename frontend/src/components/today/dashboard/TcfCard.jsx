import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { REVIEW_LINK } from "../../../hooks/useStartReview";
import { dayMonth, daysBetween } from "../../../lib/dayText";
import { isExamClose } from "../../../lib/dashboardLine";
import { Card } from "./Card";

/*
 * The TCF in one sentence, in the report's words and never as a distance; or
 * the question whether there is an exam date. In the last three days before
 * the exam it says only when it is: nothing is "below the target" then.
 *
 * `readiness` is GET /core/home/'s (kind "tcf" once a target is set), `date`
 * and `passed` the exam date of the path's goal, `today` the learner's day.
 */
const SETTINGS = "/settings/profile";

function sentence(t, lang, { readiness, date, passed, today }) {
  const left = date && !passed ? daysBetween(today, date) : null;
  if (isExamClose(left)) {
    return {
      line: left === 0 ? t("today.dash.tcf.today") : left === 1 ? t("today.dash.tcf.tomorrow") : t("today.dash.tcf.soon", { count: left }),
      more: t("today.dash.tcf.calm"),
    };
  }
  const ask = passed ? { line: t("today.dash.tcf.passed"), link: t("today.dash.tcf.next"), to: SETTINGS } : null;
  if (readiness?.kind !== "tcf") {
    if (ask) return ask;
    return date
      ? { line: t("today.dash.tcf.target"), link: t("today.dash.tcf.setTarget"), to: SETTINGS }
      : { line: t("today.dash.tcf.ask"), link: t("today.dash.tcf.add"), to: SETTINGS };
  }

  const list = (sections) =>
    new Intl.ListFormat(lang?.startsWith("fr") ? "fr" : "en-GB", { type: "conjunction" }).format(
      sections.map((s) => t(`report.sectionInLine.${s.skill}`)),
    );
  const capital = (text) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
  const having = (status) => readiness.sections.filter((s) => s.status === status);
  const [below, open, at] = [having("below_target"), having("not_enough"), having("at_target")];
  const untested = open.filter((s) => !s.exam?.tests);
  const more = [
    at.length > 0 && at.length < readiness.sections.length && t("today.dash.tcf.atTarget", { skills: list(at) }),
    below.length > 0 && untested.length > 0 && t("today.dash.tcf.untested", { skills: list(untested) }),
  ].filter(Boolean);
  return {
    line: below.length
      ? capital(t("today.dash.tcf.below", { skills: list(below) }))
      : open.length
        ? t("today.dash.tcf.notEnough", { skills: list(open) })
        : t("today.dash.tcf.onTrack"),
    more: more.join(" "),
    link: ask ? ask.link : t("today.dash.tcf.report"),
    to: ask ? SETTINGS : "/report",
  };
}

export function TcfCard({ readiness, date = null, passed = false, today }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const titleId = useId();
  const { line, more, link = t("today.dash.tcf.report"), to = "/report" } = sentence(t, lang, { readiness, date, passed, today });
  return (
    <Card labelledBy={titleId} card="tcf">
      <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
        {date && !passed ? t("today.dash.tcf.titleDate", { date: dayMonth(lang, date, { today }) }) : t("today.dash.tcf.title")}
      </h2>
      <p className="m-0 mt-1.5 text-balance break-words text-h4 text-fg">{line}</p>
      {more && <p className="m-0 mt-1 text-small text-fg-2">{more}</p>}
      <div className="mt-auto pt-2">
        <Link to={to} className={REVIEW_LINK}>{link}</Link>
      </div>
    </Card>
  );
}

export default TcfCard;
