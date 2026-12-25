import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { sessionProgress, sessionSummary } from "../../lib/todaySummary";
import { Button } from "../ui";

/*
 * Today's session on the first page: what it is built around and one button to
 * its own page, which says Start, Continue once something is answered, or See
 * it again when nothing is left.
 */
export function SessionCard({ session }) {
  const { t } = useTranslation();
  const titleId = useId();
  const { started, finished } = sessionProgress(session);
  const summary = sessionSummary(t, session);
  const label = finished ? "today.session.again" : started ? "today.session.continue" : "today.start";
  return (
    <section
      aria-labelledby={titleId}
      className="glass flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-panel p-5 sm:p-6"
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <h2 id={titleId} className="m-0 text-h3 text-fg">{t("today.session.title")}</h2>
        {summary ? <p className="m-0 mt-1 max-w-[52ch] text-body text-fg-2">{summary}</p> : null}
      </div>
      <Button asChild size="lg" variant={finished ? "secondary" : "primary"}>
        <Link to="/today/session" aria-describedby={titleId}>{t(label)}</Link>
      </Button>
    </section>
  );
}

export default SessionCard;
