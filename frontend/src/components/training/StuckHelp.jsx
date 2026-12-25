import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { unblockTraining } from "../../api/examPrep";
import { GLASS_FOCUS, cx } from "../ui";
import { PhraseButton } from "./PhraseButton";

/**
 * "Je bloque": asks the server for a nudge from the task and the text so far
 * (`getText()`), and shows two ideas to read or one sentence to tap into the text
 * (`onInsert`). A failure or the hourly limit is one calm line; the phrases under it
 * stay as they were. What comes is read out from one status kept in place.
 */
export function StuckHelp({ exerciseId, getText, onInsert }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [nudge, setNudge] = useState(null); // { ideas, sentence }
  const [problem, setProblem] = useState(null); // failed | limit
  const busyRef = useRef(false);

  const ask = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNudge(null);
    setProblem(null);
    try {
      const { data } = await unblockTraining(exerciseId, getText());
      setNudge(data);
    } catch (err) {
      setProblem(err?.response?.status === 429 ? "limit" : "failed");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 px-1">
      <button
        type="button"
        onClick={ask}
        // Not disabled: the button keeps focus while the ideas come.
        aria-disabled={busy ? "true" : undefined}
        className={cx(
          "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-accent bg-card px-5",
          "text-body font-semibold text-accent transition-colors duration-150 ease-out motion-reduce:transition-none",
          "hover:border-accent-strong hover:text-accent-strong aria-disabled:cursor-wait aria-disabled:opacity-60",
          GLASS_FOCUS,
        )}
      >
        {t("examTraining.stuck.button")}
      </button>
      <p className="m-0 mt-2 text-small text-fg-2">{t("examTraining.stuck.line")}</p>
      <div role="status" className="text-body text-fg">
        {busy && <p className="m-0 mt-2">{t("examTraining.stuck.busy")}</p>}
        {problem && <p className="m-0 mt-2">{t(`examTraining.stuck.${problem}`)}</p>}
        {nudge && (
          <p className="m-0 mt-3 text-small font-semibold text-fg-2">
            {t(nudge.sentence ? "examTraining.stuck.sentence" : "examTraining.stuck.ideas")}
          </p>
        )}
        {nudge?.ideas.length > 0 && (
          <ul lang="fr" className="m-0 mt-1 grid list-disc gap-1 pl-5">
            {nudge.ideas.map((idea, i) => (
              <li key={i} className="break-words">
                {idea}
              </li>
            ))}
          </ul>
        )}
        {nudge?.sentence && (
          <div className="mt-1">
            <PhraseButton fr={nudge.sentence} onInsert={onInsert} />
          </div>
        )}
      </div>
    </div>
  );
}
