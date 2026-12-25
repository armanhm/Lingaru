import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * Quick Ask widget for Today:
 * - Single-line glass composer passing typed learner text ONLY in React Router
 *   navigation state (`navigate("/assistant", { state: { prompt } })`) so
 *   learner text never enters URLs, browser history or server access logs.
 * - Up to 2 fixed suggestion chips built from saved session descriptors; they
 *   hand their prompt over in router state too, so session labels and article
 *   titles stay out of URLs.
 * - Up to 3 active agent shortcuts (text only, zero emojis).
 */

const CHIP =
  "inline-flex min-h-9 max-w-full items-center rounded-full border border-line-soft bg-(--sheet-fill) px-2.5 " +
  `text-caption text-fg-2 transition-colors hover:border-line hover:text-fg ${GLASS_FOCUS}`;

const AGENT_LINK =
  "inline-flex min-h-9 items-center rounded-sm text-caption font-medium text-accent-strong " +
  `underline-offset-4 hover:underline ${GLASS_FOCUS}`;

function chipCopy(t, suggestion) {
  if (!suggestion?.label) return null;
  if (suggestion.kind === "explain_point") {
    return {
      text: suggestion.label,
      prompt: t("today.quickAsk.explainPrompt", { label: suggestion.label }),
    };
  }
  if (suggestion.kind === "article_discussion") {
    return {
      text: t("today.quickAsk.discussArticle"),
      prompt: t("today.quickAsk.discussPrompt", { label: suggestion.label }),
    };
  }
  return null;
}

export function QuickAskWidget({ quickAsk }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const titleId = useId();
  const inputId = useId();
  const [text, setText] = useState("");

  const suggestions = (Array.isArray(quickAsk?.suggestions) ? quickAsk.suggestions : [])
    .map((s) => chipCopy(t, s))
    .filter(Boolean)
    .slice(0, 2);
  const agents = (Array.isArray(quickAsk?.agents) ? quickAsk.agents : []).slice(0, 3);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    navigate("/assistant", { state: { prompt: trimmed } });
  };

  return (
    <section
      aria-labelledby={titleId}
      data-widget="quick_ask"
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-5 sm:p-6"
    >
      <div className="min-w-0">
        <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
          {t("today.quickAsk.title")}
        </h2>

        <form onSubmit={handleSubmit} className="mt-2 flex min-w-0 items-center gap-1.5">
          <label htmlFor={inputId} className="sr-only">
            {t("today.quickAsk.inputLabel")}
          </label>
          <input
            id={inputId}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("today.quickAsk.placeholder")}
            className={cx(
              "min-h-10 min-w-0 flex-1 rounded-xl border border-line bg-(--sheet-fill) px-3 text-small text-fg",
              "placeholder:text-fg-3",
              GLASS_FOCUS,
            )}
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className={cx(
              "inline-flex min-h-10 shrink-0 cursor-pointer items-center rounded-xl border-0 bg-accent px-3 text-caption font-semibold text-on-accent hover:bg-accent-strong",
              "disabled:cursor-not-allowed disabled:opacity-45",
              GLASS_FOCUS,
            )}
          >
            {t("today.quickAsk.send")}
          </button>
        </form>

        {suggestions.length > 0 && (
          <ul role="list" className="m-0 mt-2.5 flex list-none flex-wrap gap-1.5 p-0">
            {suggestions.map((chip, idx) => (
              <li key={idx} className="min-w-0 max-w-full">
                <Link to="/assistant" state={{ prompt: chip.prompt }} className={CHIP}>
                  <span className="truncate">{chip.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 border-t border-line-soft pt-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {agents.length > 0 ? (
            agents.map((agent) => (
              <Link key={agent.slug} to={`/agents/${agent.slug}`} className={AGENT_LINK}>
                {agent.name}
              </Link>
            ))
          ) : (
            <Link to="/assistant" className={AGENT_LINK}>
              {t("today.quickAsk.openAssistant")}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

export default QuickAskWidget;
