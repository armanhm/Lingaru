import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { Button, Input, Select, cx } from "../../components/ui";
import { Segmented, SettingsGroup, SettingsRow, SETTINGS_FIELD } from "../../components/patterns/settings";
import InterestsGroup from "../../components/settings/InterestsGroup";
import { NCLC_TARGETS, targetBand } from "../../lib/tcf";
import { LEVELS } from "./levels";

// Each language named in itself, marked with its language for screen readers.
const UI_LANGUAGE_OPTIONS = [
  { value: "en", label: "English", lang: "en" },
  { value: "fr", label: "Français", lang: "fr" },
];

// Every IANA zone the browser knows; a short list when it cannot say.
function timezoneOptions(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = ["Europe/Paris", "Europe/London", "America/New_York", "Asia/Tokyo"];
  }
  return zones.includes(current) ? zones : [current, ...zones];
}

// Profile: the account form (interests a block inside it), then the interface
// language, which saves at once. `form` is useProfileForm, `learning`
// useLanguageSwitch and `ui` useInterfaceLanguage.
export default function ProfileSection({ form, learning, ui }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { fields, edit, profileSaving, cityError, handleProfileSave } = form;
  const { username, email, dailyGoal, targetLevel, city, timezone, tcfTarget, tcfDate } = fields;
  const { targetLanguage, handleTargetLanguageChange } = learning;
  const { uiLanguage, uiLanguageSaving, handleLanguageChange } = ui;

  return (
    <>
      <form onSubmit={handleProfileSave}>
        {/* "Account", so the group does not repeat the section's name. */}
        <SettingsGroup title={t("settings.profile.accountTitle")} description={t("settings.profile.description")}>
          <SettingsRow
            label={t("settings.profile.username")}
            htmlFor="profile-username"
            control={
              <Input
                id="profile-username"
                autoComplete="username"
                value={username}
                onChange={(e) => edit("username", e.target.value)}
                className={SETTINGS_FIELD}
                required
              />
            }
          />
          <SettingsRow
            label={t("settings.profile.email")}
            htmlFor="profile-email"
            control={
              <Input
                id="profile-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => edit("email", e.target.value)}
                className={SETTINGS_FIELD}
                required
              />
            }
          />
          <SettingsRow
            label={t("settings.profile.targetLanguage")}
            htmlFor="profile-target-language"
            control={
              <Select
                id="profile-target-language"
                value={targetLanguage}
                onChange={(e) => handleTargetLanguageChange(e.target.value)}
                wrapperClassName={SETTINGS_FIELD}
              >
                <option value="fr">{t("languages.fr")}</option>
                <option value="en">{t("languages.en")}</option>
              </Select>
            }
          />
          <SettingsRow
            label={t("settings.profile.targetLevel")}
            htmlFor="profile-target-level"
            control={
              <Select
                id="profile-target-level"
                value={targetLevel}
                onChange={(e) => edit("targetLevel", e.target.value)}
                wrapperClassName={SETTINGS_FIELD}
              >
                {LEVELS.map((level) => <option key={level} value={level}>{t(`levels.${level}`)}</option>)}
              </Select>
            }
          />
          <SettingsRow
            label={t("settings.profile.dailyGoal")}
            htmlFor="profile-daily-goal"
            control={
              <Input
                id="profile-daily-goal"
                type="number"
                min={5}
                max={180}
                value={dailyGoal}
                onChange={(e) => edit("dailyGoal", Number(e.target.value))}
                className="w-full sm:w-32"
              />
            }
          />
          {targetLanguage === "fr" && (
            <SettingsRow
              label={t("settings.profile.city")}
              htmlFor="profile-city"
              hint={
                <>
                  <span id="profile-city-note" role={cityError ? "alert" : undefined} className={cx("block", cityError && "text-err")}>
                    {cityError || t("settings.profile.cityHint")}
                  </span>
                  {!city.trim() && !cityError && (
                    <span className="mt-0.5 block">{t("settings.sky.addCity")}</span>
                  )}
                </>
              }
              control={
                <Input
                  id="profile-city"
                  value={city}
                  onChange={(e) => edit("city", e.target.value)}
                  aria-invalid={cityError ? true : undefined}
                  aria-describedby="profile-city-note"
                  className={SETTINGS_FIELD}
                />
              }
            />
          )}
          {targetLanguage === "fr" && (
            <SettingsRow
              label={t("settings.profile.timezone")}
              htmlFor="profile-timezone"
              hint={<span id="profile-timezone-hint">{t("settings.profile.timezoneHint")}</span>}
              control={
                <Select
                  id="profile-timezone"
                  value={timezone}
                  onChange={(e) => edit("timezone", e.target.value)}
                  aria-describedby="profile-timezone-hint"
                  wrapperClassName={SETTINGS_FIELD}
                >
                  {timezoneOptions(timezone).map((z) => <option key={z} value={z}>{z}</option>)}
                </Select>
              }
            />
          )}
          {targetLanguage === "fr" && (
            <SettingsRow
              label={t("settings.tcf.target")}
              htmlFor="profile-tcf-target"
              hint={<span id="profile-tcf-hint">{t("settings.tcf.hint")}</span>}
              control={
                <Select
                  id="profile-tcf-target"
                  value={tcfTarget}
                  onChange={(e) => edit("tcfTarget", e.target.value)}
                  aria-describedby="profile-tcf-hint"
                  wrapperClassName={SETTINGS_FIELD}
                >
                  <option value="">{t("settings.tcf.none")}</option>
                  {NCLC_TARGETS.map((n) => (
                    <option key={n} value={String(n)}>{t("settings.tcf.option", { nclc: n, band: targetBand(n) })}</option>
                  ))}
                </Select>
              }
            />
          )}
          {targetLanguage === "fr" && (
            <SettingsRow
              label={t("settings.tcf.date")}
              htmlFor="profile-tcf-date"
              control={
                <Input
                  id="profile-tcf-date"
                  type="date"
                  value={tcfDate}
                  onChange={(e) => edit("tcfDate", e.target.value)}
                  className={SETTINGS_FIELD}
                />
              }
            />
          )}
          {user?.target_language === "fr" && (
            <div className="py-4">
              <InterestsGroup />
            </div>
          )}
          <div className="flex justify-end py-4">
            <Button type="submit" disabled={profileSaving}>
              {profileSaving ? t("common.saving") : t("settings.profile.saveButton")}
            </Button>
          </div>
        </SettingsGroup>
      </form>

      <SettingsGroup title={t("settings.language.title")} description={t("settings.language.description")}>
        <SettingsRow
          label={t("common.language")}
          control={
            <Segmented
              label={t("settings.language.title")}
              options={UI_LANGUAGE_OPTIONS}
              value={uiLanguage}
              onChange={handleLanguageChange}
              disabled={uiLanguageSaving}
            />
          }
        />
      </SettingsGroup>
    </>
  );
}
