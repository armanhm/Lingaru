import { useTranslation } from "react-i18next";
import { Button, Select } from "../../components/ui";
import { SettingsGroup, SETTINGS_FIELD } from "../../components/patterns/settings";
import ModePicker from "../../components/settings/ModePicker";
import { LEVELS } from "./levels";

// Mode: what Lingaru is for, and the learner's level now. `form` is useModeForm.
export default function ModeSection({ form }) {
  const { t } = useTranslation();
  const { mode, proficiency, edit, modeSaving, handleModeSave } = form;

  return (
    <>
      <SettingsGroup title={t("settings.mode.title")} description={t("settings.mode.description")}>
        <div className="py-4">
          <ModePicker mode={mode} onSelect={(v) => edit("mode", v)} />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("settings.mode.currentLevelTitle")} description={t("settings.mode.currentLevelDescription")}>
        <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Select
            value={proficiency}
            onChange={(e) => edit("proficiency", e.target.value)}
            aria-label={t("settings.mode.currentLevelTitle")}
            wrapperClassName={SETTINGS_FIELD}
          >
            {[...LEVELS, "unsure"].map((level) => (
              <option key={level} value={level}>{t(`levels.${level}`)}</option>
            ))}
          </Select>
          <Button onClick={handleModeSave} disabled={modeSaving} className="self-end sm:self-auto">
            {modeSaving ? t("common.saving") : t("settings.mode.saveButton")}
          </Button>
        </div>
      </SettingsGroup>
    </>
  );
}
