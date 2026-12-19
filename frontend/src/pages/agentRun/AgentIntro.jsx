import { useTranslation } from "react-i18next";
import { CheckIcon } from "../../components/icons";

const EYEBROW = "mb-1.5 text-eyebrow font-semibold uppercase tracking-[0.14em] text-fg-2";

/*
 * The first thing in an agent's thread: what the agent is, in one glass
 * panel. Its tagline and description, then what it does (each with a drawn
 * check) and what to use it for (chips). Every part shows only when the
 * agent has it.
 */
export function AgentIntro({ agent }) {
  const { t } = useTranslation();
  const capabilities = agent.capabilities || [];
  const bestFor = agent.best_for || [];

  return (
    <div data-agent-intro="" className="glass rounded-panel p-5 animate-fade-in-up motion-reduce:animate-none sm:p-6">
      {agent.tagline && <p className="m-0 text-body font-semibold leading-snug text-fg">{agent.tagline}</p>}
      {agent.description && (
        <p className="m-0 mt-2 max-w-[65ch] text-small leading-relaxed text-fg-2">{agent.description}</p>
      )}

      {(capabilities.length > 0 || bestFor.length > 0) && (
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-line pt-4 sm:grid-cols-2">
          {capabilities.length > 0 && (
            <div>
              <p className={EYEBROW}>{t("agentRun.capabilities")}</p>
              <ul className="space-y-1">
                {capabilities.map((c) => (
                  <li key={c} className="flex items-start gap-1.5 text-small text-fg">
                    <CheckIcon mono size={16} className="mt-0.5 shrink-0 text-ok" />
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {bestFor.length > 0 && (
            <div>
              <p className={EYEBROW}>{t("agentRun.bestFor")}</p>
              <ul className="flex flex-wrap gap-1.5">
                {bestFor.map((tag) => (
                  <li
                    key={tag}
                    className="rounded-md bg-accent/10 px-2 py-0.5 text-caption font-semibold text-fg ring-1 ring-accent/40"
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default AgentIntro;
