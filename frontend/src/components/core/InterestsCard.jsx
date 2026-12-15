import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { saveInterests } from "../../api/core";
import { useScrollMore } from "../../hooks/useScrollMore";
import { Button, FilterChips, cx } from "../ui";

/*
 * The first-visit strip at the top of Today's session: which topics the
 * learner likes to read about, as one slim glass row (a short label, the
 * topics in one row that scrolls sideways, Save and Skip). On a phone the
 * label and the buttons share the first line and the topics follow. The
 * topics row shows no scrollbar (touch, a wheel or tabbing through the
 * topics scroll it) and its right edge fades while there is more to see. Picked
 * topics are toggles; Save needs at least one, Skip sends no choice. The
 * strip calls `onDone` only after the server has answered.
 */
const TOPICS = ["politics", "sports", "culture", "economy", "science", "tech", "society", "environ", "world"];

export default function InterestsCard({ onDone }) {
  const { t, i18n } = useTranslation();
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);
  const rowRef = useRef(null);
  const more = useScrollMore(rowRef);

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
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className="glass min-w-0 rounded-panel px-4 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p id={titleId} className="order-1 m-0 shrink-0 text-small font-semibold text-fg">
          {t("today.interests.title")}
        </p>
        <div className="order-2 ml-auto flex shrink-0 gap-2 sm:order-3 sm:ml-0">
          <Button
            size="sm"
            disabled={picked.length === 0}
            aria-disabled={busy || undefined}
            onClick={() => send({ picked })}
          >
            {t("today.interests.save")}
          </Button>
          <Button size="sm" variant="quiet" aria-disabled={busy || undefined} onClick={() => send({ skip: true })}>
            {t("today.interests.skip")}
          </Button>
        </div>
        {/* The topics in one row, scrolling sideways when they do not fit.
           scroll-pr-8 keeps a topic tabbed into view clear of the fade. */}
        <div
          ref={rowRef}
          data-more={more ? "true" : "false"}
          className={cx(
            "scrollbar-none order-3 -my-1 min-w-0 basis-full overflow-x-auto scroll-pr-8 px-1 py-1 sm:order-2 sm:basis-0 sm:flex-1",
            more && "scroll-more-end",
          )}
        >
          <FilterChips
            label={t("today.interests.topics")}
            options={options.map((o) => ({ ...o, lang }))}
            value={picked}
            onChange={toggle}
            surface="sheet"
            busy={busy}
            className="w-max"
          />
        </div>
      </div>
      {failed && (
        <p role="alert" className="m-0 mt-1.5 text-small text-err">{t("today.feedbackError")}</p>
      )}
    </section>
  );
}
