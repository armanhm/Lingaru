import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui";

/*
 * The recordings of this chat that have no answer yet: each waits here until
 * it is sent again or discarded.
 */
export function KeptRecordings({ recordings, disabled, onSend, onDiscard }) {
  const { t } = useTranslation();
  return recordings.map((kept) => (
    <div key={kept.id} className="glass rounded-panel px-5 py-5 sm:px-6">
      <p className="m-0 text-body text-fg">{t("assistant.recording.waiting")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={disabled} onClick={() => onSend(kept)}>
          {t("assistant.recording.sendAgain")}
        </Button>
        <Button variant="quiet" onClick={() => onDiscard(kept)}>
          {t("assistant.recording.discard")}
        </Button>
      </div>
    </div>
  ));
}
