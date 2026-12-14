import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { saveInterests } from "../../api/core";
import { Button, FilterChips, SheetBlock } from "../ui";

/*
 * The first-visit card: which topics the learner likes to read about. Picked
 * topics are toggles; Save needs at least one, Skip sends no choice. The card
 * calls `onDone` only after the server has answered.
 */
const TOPICS = ["politics", "sports", "culture", "economy", "science", "tech", "society", "environ", "world"];

export default function InterestsCard({ onDone }) {
  const { t, i18n } = useTranslation();
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);

  const toggle = (topic) =>
    setPicked((p) => (p.includes(topic) ? p.filter((x) => x !== topic) : [...p, topic]));

  const send = async (body) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await saveInterests(body);
      onDone();
    } catch {
      setFailed(true);
      busyRef.current = false;
      setBusy(false);
    }
  };

  const options = TOPICS.map((key) => ({ key, label: t(`today.topics.${key}`) }));
  const lang = i18n.language?.startsWith("fr") ? "fr" : undefined;

  return (
    <SheetBlock className="glass rounded-panel p-5 sm:p-6">
      <p className="m-0 mb-3 font-editorial text-[20px] leading-[1.3] text-fg">{t("today.interests.title")}</p>
      <FilterChips
        label={t("today.interests.topics")}
        options={options.map((o) => ({ ...o, lang }))}
        value={picked}
        onChange={toggle}
        surface="sheet"
        busy={busy}
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={picked.length === 0} aria-disabled={busy || undefined} onClick={() => send({ picked })}>
          {t("today.interests.save")}
        </Button>
        <Button variant="secondary" aria-disabled={busy || undefined} onClick={() => send({ skip: true })}>
          {t("today.interests.skip")}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="m-0 mt-2 text-small text-err">{t("today.feedbackError")}</p>
      )}
    </SheetBlock>
  );
}
