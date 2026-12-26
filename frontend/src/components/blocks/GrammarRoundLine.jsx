import { useTranslation } from "react-i18next";

/** The card of a round Grammar Coach gave, when a message is nothing else: { title, total }. */
// eslint-disable-next-line react-refresh/only-export-components -- it tells which messages this line stands for
export const roundCard = (msg) =>
  !msg.content && Array.isArray(msg.blocks) ? msg.blocks.find((b) => b?.type === "grammar_round") : undefined;

/*
 * A round in a thread: one quiet line on the sky, where the message would be
 * an empty bubble. The questions themselves stand under the thread, on Grammar
 * Coach's own page (pages/agentRun/CoachRound.jsx).
 */
export function GrammarRoundLine({ card }) {
  const { t } = useTranslation();
  return (
    <p className="m-0 text-center text-caption text-fg [overflow-wrap:anywhere]">
      {t("coach.roundLine", { count: card.total, title: card.title })}
    </p>
  );
}
