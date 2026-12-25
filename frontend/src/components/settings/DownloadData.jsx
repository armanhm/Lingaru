import { useTranslation } from "react-i18next";
import { Button } from "../ui";

const MB = 1024 * 1024;

/**
 * The button that saves the learner's data and the line that says how it goes.
 * `download` comes from useDataDownload. The button stays enabled while it
 * runs (a second press does nothing), so keyboard focus is never lost.
 */
export function DownloadData({ download, variant = "secondary" }) {
  const { t, i18n } = useTranslation();
  const { state, bytes, start } = download;
  const running = state === "running";
  const size = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(bytes / MB);
  const failed = state === "failed" || state === "limited";
  return (
    <div className="space-y-2">
      <Button
        variant={variant}
        onClick={start}
        aria-disabled={running ? "true" : undefined}
        aria-busy={running ? "true" : undefined}
        className="max-w-full whitespace-normal"
      >
        {t("settings.data.button")}
      </Button>
      {/* Always there, so a screen reader hears each change; the size is for the eye only. */}
      <div role="status" className={`m-0 text-small ${failed ? "text-err" : "text-fg-2"}`}>
        {state !== "idle" && t(`settings.data.${state}`)}
        {running && bytes > 0 && <span aria-hidden="true"> {t("settings.data.size", { size })}</span>}
      </div>
    </div>
  );
}
