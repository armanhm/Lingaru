import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getInterests, toggleInterest } from "../../api/core";
import { FilterChips } from "../ui/FilterChips";

/**
 * The 9 interest topics as toggles. Each press is saved at once and the
 * server's answer is what shows; a failed save keeps the old state.
 */
export default function InterestsGroup() {
  const { t } = useTranslation();
  const [topics, setTopics] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const res = await getInterests();
      if (alive.current) setTopics(res.data.topics);
    } catch {
      if (alive.current) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const onChange = async (topic) => {
    if (inFlight.current) return;
    const current = topics.find((x) => x.topic === topic);
    inFlight.current = true;
    setBusy(true);
    setSaveFailed(false);
    try {
      const res = await toggleInterest(topic, !current.picked);
      if (alive.current) setTopics(res.data.topics);
    } catch {
      if (alive.current) setSaveFailed(true);
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  };

  return (
    <div>
      {/* A block inside the Profile group's glass panel (Settings). */}
      <h4 className="m-0 text-body text-fg">{t("settings.interests.title")}</h4>
      <p className="m-0 mt-0.5 mb-3 text-small text-fg-2">{t("settings.interests.hint")}</p>
      {loadFailed && (
        <p role="alert" className="m-0 text-small text-err">
          {t("settings.interests.loadError")}{" "}
          <button
            type="button"
            onClick={load}
            className="min-h-11 rounded-sm font-medium underline underline-offset-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t("settings.interests.retry")}
          </button>
        </p>
      )}
      {topics && (
        <FilterChips
          label={t("settings.interests.title")}
          options={topics.map((x) => ({ key: x.topic, label: t(`today.topics.${x.topic}`) }))}
          value={topics.filter((x) => x.picked).map((x) => x.topic)}
          onChange={onChange}
          busy={busy}
        />
      )}
      {saveFailed && (
        <p role="alert" className="m-0 mt-2 text-small text-err">
          {t("settings.interests.saveError")}
        </p>
      )}
    </div>
  );
}
