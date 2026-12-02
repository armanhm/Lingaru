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
      <h3 className="block text-caption font-semibold text-surface-700 dark:text-surface-300 mb-1.5 uppercase tracking-wide">
        {t("settings.interests.title")}
      </h3>
      <p className="mb-2 text-caption text-surface-500">{t("settings.interests.hint")}</p>
      {loadFailed && (
        <p role="alert" className="text-caption text-danger-600">
          {t("settings.interests.loadError")}{" "}
          <button type="button" onClick={load} className="font-medium underline underline-offset-2">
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
        <p role="alert" className="mt-2 text-caption text-danger-600">
          {t("settings.interests.saveError")}
        </p>
      )}
    </div>
  );
}
