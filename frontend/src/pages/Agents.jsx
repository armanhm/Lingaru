import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { getAgents } from "../api/agents";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { GLASS_FOCUS, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader, Tile, TileGrid } from "../components/patterns/library";

// The tip's link to the Assistant, inside its glass panel: the glass link style.
const TIP_LINK = cx("rounded-sm text-accent-strong underline underline-offset-4", GLASS_FOCUS);

/*
 * Agents, a library in Ask, on the sky: one tile per agent (its name and
 * tagline) opening its run, every tile as tall as the tallest (TileGrid).
 * The agent's details (its output, what it is best for) are on the run
 * page. Under the grid, a tip: any agent can be called from the Assistant.
 */
export default function Agents() {
  const { t } = useTranslation();
  const [agents, setAgents] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    let live = true;
    getAgents()
      .then((res) => {
        if (live) setAgents(res.data || []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: agents !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setAgents(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("agents.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (agents === null) {
    body = <PageState kind="loading" />;
  } else if (agents.length === 0) {
    body = <PageState kind="empty" message={t("agents.empty")} />;
  } else {
    body = (
      <TileGrid label={t("agents.listLabel")}>
        {agents.map((agent) => (
          <Tile key={agent.slug} title={agent.name} status={agent.tagline} to={`/agents/${agent.slug}`} />
        ))}
      </TileGrid>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("agents.eyebrow")}
        title={t("agents.pageTitle")}
        line={agents ? t("agents.count", { count: agents.length }) : ""}
        titleRef={titleRef}
      />
      <div className="space-y-6">
        {body}
        <div className="glass rounded-panel px-5 py-5 sm:px-6">
          <p className="m-0 text-body text-fg [overflow-wrap:anywhere]">
            <Trans
              i18nKey="agents.tip"
              components={{
                assistant: <Link to="/assistant" className={TIP_LINK} />,
                code: <code className="font-mono" />,
              }}
            />
          </p>
        </div>
      </div>
    </div>
  );
}
