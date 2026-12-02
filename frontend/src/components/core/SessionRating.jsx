import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FilterChips } from "../ui";

const RATINGS = ["too_easy", "about_right", "too_hard"];

/*
 * "This session was: too easy, about right, too hard", shown once every
 * question is answered. `value` is the saved rating (from the server) or
 * null; pressing the selected one again clears it. `onRate(next)` returns a
 * promise; nothing changes here until the parent has the response. A closed
 * session (409) says so; any other failure says it could not save.
 */
export default function SessionRating({ value, onRate }) {
  const { t } = useTranslation();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const choose = async (key) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onRate(key === value ? null : key);
    } catch (e) {
      setError(e?.response?.status === 409 ? "sessionClosed" : "feedbackError");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mt-4">
      <p aria-hidden="true" className="m-0 mb-2 text-body text-fg">{t("today.ratingLabel")}</p>
      <FilterChips
        label={t("today.ratingLabel")}
        options={RATINGS.map((key) => ({ key, label: t(`today.rating.${key}`) }))}
        value={value}
        onChange={choose}
        surface="sheet"
        busy={busy}
      />
      <p role="status" className="sr-only">{value ? t(`today.rating.${value}`) : ""}</p>
      {error && <p role="alert" className="m-0 mt-2 text-small text-err">{t(`today.${error}`)}</p>}
    </div>
  );
}
