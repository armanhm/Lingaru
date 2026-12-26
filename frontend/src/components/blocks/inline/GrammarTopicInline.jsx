import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../../contexts/AuthContext";
import { getGrammarTopic } from "../../../api/grammar";
import InlineRoundWidget from "../InlineRoundWidget";

const isText = (value) => typeof value === "string" && value.trim() !== "";

// The server sends each example as { fr, en }. One without a sentence in the
// language being learned, or of another shape, is left out.
function readExamples(examples, lang, other) {
  if (!Array.isArray(examples)) return [];
  return examples
    .filter((ex) => isText(ex?.[lang]))
    .slice(0, 2)
    .map((ex) => ({ text: ex[lang], translation: isText(ex[other]) ? ex[other] : null }));
}

/**
 * Inline grammar topic card: read-only summary of a grammar concept the
 * agent references (e.g. "le subjonctif présent"). Agent passes
 * config.slug; we fetch the topic and surface title + summary + first
 * couple of examples. Tap "Do the exercise →" to start the actual drill.
 *
 * No agent slug → display a hint that the agent needs to be explicit.
 */
export default function GrammarTopicInline({ config = {} }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [lang, other] = user?.target_language === "en" ? ["en", "fr"] : ["fr", "en"];
  const slug = config.slug || null;
  const [topic, setTopic] = useState(null);
  // The slug whose request has answered: until then the card is loading.
  const [settled, setSettled] = useState(null);
  const [failed, setFailed] = useState(false);
  const loading = !!slug && settled !== slug;

  useEffect(() => {
    if (!slug) return undefined;
    let alive = true;
    getGrammarTopic(slug)
      .then((res) => alive && setTopic(res.data))
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setSettled(slug));
    return () => { alive = false; };
  }, [slug]);

  const empty = !topic && !loading;
  const examples = readExamples(topic?.examples, lang, other);

  return (
    <InlineRoundWidget
      title={t("chat.rounds.grammar.title")}
      loading={loading}
      empty={empty}
      emptyMessage={t(failed ? "chat.rounds.grammar.notFound" : "chat.rounds.grammar.needTopic")}
      // Read-only: no "Another one" loop, just a deep-link to the drill
      fullSessionTo={topic ? `/grammar/topics/${topic.slug}` : "/grammar"}
      fullSessionLabel={t(topic ? "chat.rounds.grammar.drill" : "chat.rounds.grammar.open")}
    >
      {topic && (
        <div className="space-y-2">
          <h3 className="text-[16px] font-extrabold text-surface-900 dark:text-surface-50 leading-tight">
            {topic.title}
          </h3>
          {topic.cefr_level && (
            <span className="inline-block text-[11px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400">
              {topic.cefr_level}
            </span>
          )}
          {topic.summary && (
            <p className="text-[13px] text-surface-700 dark:text-surface-300 leading-snug">
              {topic.summary}
            </p>
          )}
          {examples.length > 0 && (
            <ul className="text-[12.5px] text-surface-600 dark:text-surface-400 space-y-0.5 pl-3 list-disc">
              {examples.map((ex, i) => (
                <li key={i}>
                  <span lang={lang} className="italic text-surface-900 dark:text-surface-100">{ex.text}</span>
                  {ex.translation && <span lang={other} className="block">{ex.translation}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </InlineRoundWidget>
  );
}
