import { useState } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import client from "../api/client";
import { Button, Dialog, Input, Select, cx } from "../components/ui";
import {
  Segmented,
  SettingsGroup,
  SettingsLayout,
  SettingsRow,
  SETTINGS_FIELD,
} from "../components/patterns/settings";
import InterestsGroup from "../components/settings/InterestsGroup";
import { useAccountForm } from "../components/settings/useAccountForm";
import { useDataDownload } from "../components/settings/useDataDownload";
import { NCLC_TARGETS, targetBand } from "../lib/tcf";
import AppearanceSection from "./settings/AppearanceSection";
import GamesSection from "./settings/GamesSection";
import LearningSection from "./settings/LearningSection";
import MemorySection from "./settings/MemorySection";
import ModeSection from "./settings/ModeSection";
import SecuritySection from "./settings/SecuritySection";
import { LEVELS } from "./settings/levels";
import { useMenuPlace } from "./settings/useMenuPlace";
import { useModeForm } from "./settings/useModeForm";
import { usePasswordForm } from "./settings/usePasswordForm";
import { usePrefsForm } from "./settings/usePrefsForm";

// Each language named in itself, marked with its language for screen readers.
const UI_LANGUAGE_OPTIONS = [
  { value: "en", label: "English", lang: "en" },
  { value: "fr", label: "Français", lang: "fr" },
];

// The seven sections, in the order of the old tabs; each opens at
// /settings/<key>.
const SECTIONS = [
  { key: "profile", labelKey: "settings.tabs.profile" },
  { key: "appearance", labelKey: "settings.tabs.appearance" },
  { key: "learning", labelKey: "settings.tabs.learning" },
  { key: "games", labelKey: "settings.tabs.games" },
  { key: "security", labelKey: "settings.tabs.security" },
  { key: "memory", labelKey: "settings.tabs.memory" },
  { key: "mode", labelKey: "settings.tabs.mode" },
];
const SECTION_KEYS = SECTIONS.map((s) => s.key);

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

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const { t, i18n } = useTranslation();
  const { section } = useParams();
  const location = useLocation();

  // Every field that waits for a Save button, in all sections: saving one
  // section never resets what is typed in another.
  const account = useAccountForm(user);
  const { form, saved, edit, markSaved } = account;
  const { username, email, dailyGoal, targetLevel, city, timezone, tcfTarget, tcfDate } = form;
  const prefs = usePrefsForm(account);
  const mode = useModeForm(account);

  const [profileSaving, setProfileSaving] = useState(false);
  const [cityError, setCityError] = useState(null);

  // The language to learn is changed in a dialog, never edited here.
  const targetLanguage = user?.target_language || "fr";
  const [pendingLanguage, setPendingLanguage] = useState(null);

  // UI language (en / fr). Stored on the user, applied via LanguageProvider. It
  // saves at once: what was picked shows until the account is read again.
  const [pickedLanguage, setPickedLanguage] = useState(null);
  const [uiLanguageSaving, setUiLanguageSaving] = useState(false);
  const uiLanguage =
    (pickedLanguage?.user === user && pickedLanguage.language) ||
    user?.ui_language ||
    i18n.language?.split("-")[0] ||
    "en";

  const menu = useMenuPlace();
  const password = usePasswordForm();
  // The learner's data as a file: one download for its group and the delete dialog.
  const download = useDataDownload();

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    setCityError(null);
    try {
      const body = { username, email, daily_goal_minutes: dailyGoal, target_level: targetLevel };
      if (city.trim() !== saved.city) body.city = city.trim();
      if (timezone !== saved.timezone) body.timezone = timezone;
      if (targetLanguage === "fr") {
        body.tcf_target_nclc = tcfTarget === "" ? null : Number(tcfTarget);
        body.tcf_exam_date = tcfDate || null;
      }
      const res = await client.patch("/users/me/", body);
      // The server may correct the name ("lyon" becomes "Lyon, ...").
      const savedCity = typeof res?.data?.city === "string" ? res.data.city : city.trim();
      const sent = { username, email, dailyGoal, targetLevel, city, timezone };
      if (targetLanguage === "fr") Object.assign(sent, { tcfTarget, tcfDate });
      markSaved(sent, { city: savedCity });
      refreshUser?.()?.catch?.(() => {});
      showToast(t("settings.profile.savedToast"), "success");
    } catch (err) {
      if (err.response?.data?.city) {
        setCityError(t("settings.profile.cityNotFound"));
        return;
      }
      const detail =
        err.response?.data?.username?.[0] ||
        err.response?.data?.email?.[0] ||
        err.response?.data?.detail ||
        t("settings.profile.errorFallback");
      showToast(detail, "error");
    } finally {
      setProfileSaving(false);
    }
  };

  const handleLanguageChange = async (next) => {
    if (next === uiLanguage) return;
    const before = uiLanguage;
    let saved = false;
    setPickedLanguage({ user, language: next });
    // Apply immediately so the user sees the change before the request
    // returns. LanguageProvider will reconcile after refreshUser() too.
    i18n.changeLanguage(next);
    setUiLanguageSaving(true);
    try {
      // A choice of the learner's own: from now on it no longer goes with the
      // language they learn (confirmLanguageSwitch).
      await client.patch("/users/me/", {
        ui_language: next,
        preferences: { ui_language_follows_target: null },
      });
      saved = true;
      await refreshUser();
      showToast(t("settings.language.savedToast"), "success");
    } catch {
      if (!saved) {
        setPickedLanguage(null);
        i18n.changeLanguage(before);
      }
      showToast(t("settings.language.errorToast"), "error");
    } finally {
      setUiLanguageSaving(false);
    }
  };

  const handleTargetLanguageChange = (newLang) => {
    if (newLang === targetLanguage) return;
    setPendingLanguage(newLang);
  };

  const confirmLanguageSwitch = async () => {
    if (!pendingLanguage) return;
    try {
      // The interface language the learner chose stays. Without a choice, the
      // interface goes with the language they learn, on every switch: the
      // preference tells such a value from a chosen one. The account is read
      // first, since the choice may have been made in another tab.
      const { data: account } = await client.get("/users/me/");
      const body = { target_language: pendingLanguage };
      if (!account.ui_language || account.preferences?.ui_language_follows_target) {
        body.ui_language = pendingLanguage;
        body.preferences = { ui_language_follows_target: true };
      }
      await client.patch("/users/me/", body);
      // Soft reload so all content lists refetch with the new language.
      window.location.reload();
    } catch {
      showToast(t("settings.profile.targetLanguageErrorToast"), "error");
      setPendingLanguage(null);
    }
  };

  const cancelLanguageSwitch = () => setPendingLanguage(null);

  // Old links named the tab in a query or a hash (/settings?tab=memory,
  // /settings#memory): they open the section's own address. An unknown
  // section is the list.
  const legacy = new URLSearchParams(location.search).get("tab") || location.hash.slice(1);
  if (!section && SECTION_KEYS.includes(legacy)) return <Navigate to={`/settings/${legacy}`} replace />;
  if (section && !SECTION_KEYS.includes(section)) return <Navigate to="/settings" replace />;
  const current = section ?? null;

  const renderSection = (key) => {
    switch (key) {
      case "appearance":
        return <AppearanceSection menu={menu} />;

      case "learning":
        return <LearningSection form={prefs} />;

      case "games":
        return <GamesSection form={prefs} />;

      case "security":
        return <SecuritySection form={password} download={download} />;

      case "memory":
        return <MemorySection />;

      case "mode":
        return <ModeSection form={mode} />;

      default:
        // Profile: the account form (interests a block inside it), then the
        // interface language, which saves at once.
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
  };

  return (
    <>
      <SettingsLayout
        title={t("settings.pageTitle")}
        sections={SECTIONS.map((s) => ({ key: s.key, label: t(s.labelKey) }))}
        current={current}
        basePath="/settings"
      >
        {/* At /settings: the first section on a wide screen, none on a phone. */}
        {renderSection}
      </SettingsLayout>

      <Dialog
        open={Boolean(pendingLanguage)}
        onOpenChange={(open) => { if (!open) cancelLanguageSwitch(); }}
        title={pendingLanguage ? t("settings.profile.switchLanguageConfirmTitle", { language: t(`languages.${pendingLanguage}`) }) : ""}
        description={
          pendingLanguage
            ? t("settings.profile.switchLanguageConfirmBody", {
                currentLanguage: t(`languages.${targetLanguage}`),
                language: t(`languages.${pendingLanguage}`),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="quiet" onClick={cancelLanguageSwitch}>
              {t("settings.profile.switchLanguageConfirmCancel")}
            </Button>
            <Button onClick={confirmLanguageSwitch}>{t("settings.profile.switchLanguageConfirmYes")}</Button>
          </>
        }
      />
    </>
  );
}
