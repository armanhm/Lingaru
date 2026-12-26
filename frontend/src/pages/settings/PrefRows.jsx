import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui";
import { SettingsRow, Stepper } from "../../components/patterns/settings";

// What Learning and Games share. `form` is usePrefsForm.

export function SavePrefs({ form }) {
  const { t } = useTranslation();
  const { prefsSaving, handlePrefsSave } = form;
  return (
    <div className="mt-6 flex justify-end">
      <Button onClick={handlePrefsSave} disabled={prefsSaving}>
        {prefsSaving ? t("common.saving") : t("settings.prefs.save")}
      </Button>
    </div>
  );
}

// A number of a section: its label and hint are settings.<section>.rows.<pref>.
export function StepperRow({ form, section, pref, min, max, step }) {
  const { t } = useTranslation();
  const { prefs, editPref } = form;
  const label = t(`settings.${section}.rows.${pref}.label`);
  return (
    <SettingsRow
      label={label}
      hint={t(`settings.${section}.rows.${pref}.hint`)}
      control={<Stepper label={label} value={prefs[pref]} onChange={(v) => editPref(pref, v)} min={min} max={max} step={step} />}
    />
  );
}
