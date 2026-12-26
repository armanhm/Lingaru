import { useTranslation } from "react-i18next";
import { Switch } from "../../components/ui";
import { ChoiceList, Segmented, SettingsGroup, SettingsRow } from "../../components/patterns/settings";
import { cardsADay } from "../../lib/flashcardWork";
import { SavePrefs, StepperRow } from "./PrefRows";

// The new flashcards a day the server accepts (SRS_NEW_PER_DAY_CHOICES).
const NEW_WORDS = [0, 5, 10, 20];

// How sure a learner can choose to be of a flashcard (SRS_TARGET_CHOICES).
const TARGETS = [85, 90, 95];

// Learning: flashcards, practice and coaching. `form` is usePrefsForm.
export default function LearningSection({ form }) {
  const { t } = useTranslation();
  const { prefs, correctChat, edit, editPref } = form;

  // A preference row's label and hint: settings.learning.rows.<preference>.
  const rowText = (key) => ({
    label: t(`settings.learning.rows.${key}.label`),
    hint: t(`settings.learning.rows.${key}.hint`),
  });

  const switchRow = (key) => (
    <SettingsRow
      {...rowText(key)}
      htmlFor={`pref-${key}`}
      control={<Switch id={`pref-${key}`} checked={prefs[key]} onCheckedChange={(v) => editPref(key, v)} />}
    />
  );

  // Each of the two flashcard choices shows the work it means with the other.
  const newWords = prefs.srs_new_per_day;
  const target = prefs.srs_target;
  const cardsText = (sure, words) => t("settings.learning.rows.srs_new_per_day.cards", { count: cardsADay(sure, words) });

  return (
    <>
      <SettingsGroup title={t("settings.learning.flashcards.title")} description={t("settings.learning.flashcards.description")}>
        <ChoiceList
          {...rowText("srs_new_per_day")}
          options={NEW_WORDS.map((value) => ({
            value,
            label: t(`settings.learning.rows.srs_new_per_day.options.${value}`),
            note: value === 0 ? t("settings.learning.rows.srs_new_per_day.none") : cardsText(target, value),
          }))}
          value={newWords}
          onChange={(v) => editPref("srs_new_per_day", v)}
        />
        <ChoiceList
          {...rowText("srs_target")}
          options={TARGETS.map((value) => ({
            value,
            label: t(`settings.learning.rows.srs_target.options.${value}`),
            note: newWords === 0 ? t(`settings.learning.rows.srs_target.reviews.${value}`) : cardsText(value, newWords),
          }))}
          value={target}
          onChange={(v) => editPref("srs_target", v)}
        />
        {switchRow("show_pronunciation")}
        {switchRow("show_example_sentences")}
        {switchRow("autoplay_audio")}
      </SettingsGroup>

      <SettingsGroup title={t("settings.learning.practice.title")} description={t("settings.learning.practice.description")}>
        <StepperRow form={form} section="learning" pref="quiz_questions" min={5} max={50} step={5} />
        <SettingsRow
          {...rowText("quiz_difficulty")}
          control={
            <Segmented
              label={t("settings.learning.rows.quiz_difficulty.label")}
              options={["easy", "mixed", "hard"].map((value) => ({
                value,
                label: t(`settings.learning.difficulty.${value}`),
              }))}
              value={prefs.quiz_difficulty}
              onChange={(v) => editPref("quiz_difficulty", v)}
            />
          }
        />
        <StepperRow form={form} section="learning" pref="conjugation_questions" min={5} max={50} step={5} />
        <StepperRow form={form} section="learning" pref="dictation_rounds" min={1} max={20} step={1} />
      </SettingsGroup>

      <SettingsGroup title={t("settings.learning.coaching.title")} description={t("settings.learning.coaching.description")}>
        {switchRow("coaching_tips")}
        {switchRow("daily_reminder")}
        <SettingsRow
          {...rowText("correct_chat")}
          htmlFor="pref-correct_chat"
          control={<Switch id="pref-correct_chat" checked={correctChat} onCheckedChange={(v) => edit("correctChat", v)} />}
        />
      </SettingsGroup>

      <SavePrefs form={form} />
    </>
  );
}
