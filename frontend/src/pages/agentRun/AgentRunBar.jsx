import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../../components/ui";
import { ChevronDownIcon } from "../../components/icons";
import { CHAT_PAGE } from "../../components/patterns/chat";
import { BAR_BUTTON } from "../assistant/content";
import { SparkleGlyph } from "../assistant/icons";

const BUTTON = "inline-flex " + BAR_BUTTON;

// A clock face: the sessions this agent had before.
function ClockGlyph(p) {
  return (
    <svg aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 2" />
    </svg>
  );
}

/*
 * The page bar of an agent's run, straight on the sky, as the Assistant's
 * is: the way back to every agent, the agent's handle (`@slug`) over its
 * name (the page's h1, focusable from code for useRetryFocus), then
 * Sessions, with how many there are, and New session, both below lg only: the
 * side list has them on wide screens. Its text uses on-sky tokens; its controls are round glass, each at least 44 px. On a phone the
 * labels of the back link and the two buttons are read, not shown.
 *
 * Until the agent is loaded (`name` empty), and when it will not load,
 * only the back link and the handle show, and the handle is the h1, so the
 * page always has one. `starting` marks New session aria-disabled: it keeps the
 * focus while a session starts or a message is on its way (the page's
 * handler ignores the press).
 */
export function AgentRunBar({ slug, name, titleRef, sessionCount = 0, onOpenSessions, onNewSession, starting = false }) {
  const { t } = useTranslation();
  return (
    <div className={cx(CHAT_PAGE, "flex shrink-0 items-center gap-1 pt-2 pb-3 sm:gap-2")}>
      <Link to="/agents" className={cx(BUTTON, "sm:pr-3 sm:pl-2")}>
        <ChevronDownIcon mono size={18} className="rotate-90" />
        <span className="sr-only sm:not-sr-only">{t("agentRun.back")}</span>
      </Link>

      <div className="ml-1 min-w-0 flex-1">
        {name ? (
          <>
            <p className="m-0 truncate font-mono text-caption text-fg">@{slug}</p>
            <h1
              ref={titleRef}
              tabIndex={-1}
              className="m-0 truncate font-editorial text-h4 leading-tight text-fg focus:outline-hidden sm:text-h3"
            >
              {name}
            </h1>
          </>
        ) : (
          <h1 className="m-0 truncate font-mono text-caption font-normal text-fg">@{slug}</h1>
        )}
      </div>

      {name && (
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={onOpenSessions}
            aria-label={sessionCount > 0 ? `${t("agentRun.sessions")} ${sessionCount}` : undefined}
            className={cx(BUTTON, "px-2.5 sm:px-3 lg:hidden")}
          >
            <ClockGlyph className="h-4 w-4" />
            <span className="sr-only sm:not-sr-only">{t("agentRun.sessions")}</span>
            {sessionCount > 0 && <span className="num">{sessionCount}</span>}
          </button>
          <button
            type="button"
            onClick={onNewSession}
            aria-disabled={starting || undefined}
            className={cx(BUTTON, "sm:px-3 lg:hidden aria-disabled:cursor-not-allowed aria-disabled:opacity-60")}
          >
            <SparkleGlyph className="h-3.5 w-3.5" />
            <span className="sr-only sm:not-sr-only">{t("agentRun.newSession")}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default AgentRunBar;
