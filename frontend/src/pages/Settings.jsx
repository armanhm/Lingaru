import { useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { useSky } from "../contexts/SkyContext";
import { useToast } from "../contexts/ToastContext";
import client from "../api/client";
import { Button, Dialog, Input, Select, Switch, cx } from "../components/ui";
import {
  ChoiceList,
  Segmented,
  SettingsGroup,
  SettingsLayout,
  SettingsRow,
  Stepper,
  SETTINGS_FIELD,
} from "../components/patterns/settings";
import ModePicker from "../components/settings/ModePicker";
import InterestsGroup from "../components/settings/InterestsGroup";
import { DeleteAccount } from "../components/settings/DeleteAccount";
import { DownloadData } from "../components/settings/DownloadData";
import { useAccountForm } from "../components/settings/useAccountForm";
import { useDataDownload } from "../components/settings/useDataDownload";
import { ThemePicker } from "../components/settings/ThemePicker";
import { cardsADay } from "../lib/flashcardWork";
import { NCLC_TARGETS, targetBand } from "../lib/tcf";
import { ErrorIcon, WarningIcon } from "../components/icons";
import { useMenuGlass } from "../hooks/useMenuGlass";
import { setSavedMenuPosition, useSavedMenuPosition } from "../hooks/useMenuPosition";
import { MENU_POSITIONS } from "../lib/menuPosition";
import MemorySection from "./settings/MemorySection";

// Each language named in itself, marked with its language for screen readers.
const UI_LANGUAGE_OPTIONS = [
  { value: "en", label: "English", lang: "en" },
  { value: "fr", label: "Français", lang: "fr" },
];

// The CEFR levels (levels.* in the locales); the mode's level also offers
// "unsure".
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

// The new flashcards a day the server accepts (SRS_NEW_PER_DAY_CHOICES).
const NEW_WORDS = [0, 5, 10, 20];

// How sure a learner can choose to be of a flashcard (SRS_TARGET_CHOICES).
const TARGETS = [85, 90, 95];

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

// Each mini game's options, one group per game; the titles are
// settings.games.groups.<key>, each row's label and hint
// settings.games.rows.<preference>.
const GAME_GROUPS = [
  {
    key: "wordScramble",
    rows: [
      { key: "word_scramble_rounds", min: 3, max: 20, step: 1 },
      { key: "word_scramble_timer", min: 10, max: 60, step: 5 },
    ],
  },
  {
    key: "matchPairs",
    rows: [
      { key: "match_pairs_count", min: 4, max: 10, step: 1 },
      { key: "match_pairs_preview", min: 1, max: 10, step: 1 },
    ],
  },
  { key: "genderSnap", rows: [{ key: "gender_snap_rounds", min: 5, max: 20, step: 1 }] },
  { key: "missingLetter", rows: [{ key: "missing_letter_rounds", min: 3, max: 20, step: 1 }] },
  {
    key: "speedRound",
    rows: [
      { key: "speed_round_questions", min: 5, max: 30, step: 1 },
      { key: "speed_round_timer", min: 15, max: 120, step: 5 },
    ],
  },
  { key: "listeningChallenge", rows: [{ key: "listening_challenge_rounds", min: 3, max: 20, step: 1 }] },
];

// A label above a field inside a block (the password change).
const BLOCK_LABEL = "mb-1.5 block text-small font-medium text-fg";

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

// "/start" in the not-linked line is a command to type: shown as code.
function withCommand(text, command) {
  const at = text.indexOf(command);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <code className="rounded-sm bg-(--sheet-fill) px-1.5 py-0.5 font-mono text-small">{command}</code>
      {text.slice(at + command.length)}
    </>
  );
}

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme, sceneTime, setSceneTime } = useSky();
  const { showToast } = useToast();
  const { t, i18n } = useTranslation();
  const { section } = useParams();
  const location = useLocation();

  // Every field that waits for a Save button, in all sections: saving one
  // section never resets what is typed in another.
  const { form, saved, edit, editPref, markSaved } = useAccountForm(user);
  const { username, email, dailyGoal, targetLevel, city, timezone, tcfTarget, tcfDate } = form;
  const { mode, proficiency, prefs, correctChat } = form;

  const [profileSaving, setProfileSaving] = useState(false);
  const [cityError, setCityError] = useState(null);
  const [modeSaving, setModeSaving] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);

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

  // Where the glass menu sits on a wide screen (hooks/useMenuPosition.js).
  const menuPosition = useSavedMenuPosition();
  const [clearGlass, setClearGlass] = useMenuGlass();
  // A save in flight: a second choice waits for it. The radios stay enabled,
  // so keyboard focus never drops to the page.
  const menuSaving = useRef(false);

  // Password
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState(null);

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

  const handleModeSave = async () => {
    setModeSaving(true);
    try {
      await client.patch("/users/me/", { mode, proficiency_level: proficiency });
      markSaved({ mode, proficiency });
      await refreshUser();
      showToast(t(`modes.${mode}.title`), "success");
    } catch {
      showToast(t("settings.mode.errorToast"), "error");
    } finally {
      setModeSaving(false);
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

  const handlePrefsSave = async () => {
    setPrefsSaving(true);
    try {
      // `prefs` has only the keys this form owns: the server merges preferences,
      // so a stale tab never sends back an old menu_position or today_widgets.
      await client.patch("/users/me/", { preferences: prefs, correct_chat_messages: correctChat });
      markSaved({ prefs, correctChat });
      await refreshUser();
      showToast(t("settings.prefs.savedToast"), "success");
    } catch {
      showToast(t("settings.prefs.errorToast"), "error");
    } finally {
      setPrefsSaving(false);
    }
  };

  // The menu moves the moment the learner chooses; only the place is sent
  // (the server merges preferences, so nothing else is touched, never unsaved
  // edits from Learning), and it is put back if the save fails.
  const handleMenuPosition = async (next) => {
    const before = menuPosition;
    if (next === before || menuSaving.current) return;
    menuSaving.current = true;
    setSavedMenuPosition(next);
    try {
      await client.patch("/users/me/", { preferences: { menu_position: next } });
      refreshUser?.()?.catch?.(() => {});
    } catch {
      setSavedMenuPosition(before);
      showToast(t("settings.menu.position.errorToast"), "error");
    } finally {
      menuSaving.current = false;
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError(t("settings.security.passwordMismatch"));
      return;
    }
    setPasswordSaving(true);
    try {
      await client.put("/users/change-password/", {
        old_password: oldPassword,
        new_password: newPassword,
      });
      showToast(t("settings.security.passwordChangedToast"), "success");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      const detail =
        err.response?.data?.old_password ||
        err.response?.data?.new_password ||
        err.response?.data?.detail ||
        t("settings.security.passwordErrorFallback");
      setPasswordError(Array.isArray(detail) ? detail[0] : detail);
    } finally {
      setPasswordSaving(false);
    }
  };

  // Old links named the tab in a query or a hash (/settings?tab=memory,
  // /settings#memory): they open the section's own address. An unknown
  // section is the list.
  const legacy = new URLSearchParams(location.search).get("tab") || location.hash.slice(1);
  if (!section && SECTION_KEYS.includes(legacy)) return <Navigate to={`/settings/${legacy}`} replace />;
  if (section && !SECTION_KEYS.includes(section)) return <Navigate to="/settings" replace />;
  const current = section ?? null;

  const savePrefsButton = (
    <div className="mt-6 flex justify-end">
      <Button onClick={handlePrefsSave} disabled={prefsSaving}>
        {prefsSaving ? t("common.saving") : t("settings.prefs.save")}
      </Button>
    </div>
  );

  // A preference row's label and hint: settings.<section>.rows.<preference>.
  const rowText = (section, key) => ({
    label: t(`settings.${section}.rows.${key}.label`),
    hint: t(`settings.${section}.rows.${key}.hint`),
  });

  const stepperRow = (section, { key, min, max, step }) => {
    const { label, hint } = rowText(section, key);
    return (
      <SettingsRow
        key={key}
        label={label}
        hint={hint}
        control={<Stepper label={label} value={prefs[key]} onChange={(v) => editPref(key, v)} min={min} max={max} step={step} />}
      />
    );
  };

  const switchRow = (key) => (
    <SettingsRow
      {...rowText("learning", key)}
      htmlFor={`pref-${key}`}
      control={<Switch id={`pref-${key}`} checked={prefs[key]} onCheckedChange={(v) => editPref(key, v)} />}
    />
  );

  // Each of the two flashcard choices shows the work it means with the other.
  const newWords = prefs.srs_new_per_day;
  const target = prefs.srs_target;
  const cardsText = (sure, words) => t("settings.learning.rows.srs_new_per_day.cards", { count: cardsADay(sure, words) });

  const renderSection = (key) => {
    switch (key) {
      case "appearance":
        return (
          <>
            {/* The choice of theme is a block of its own under the group's title. */}
            <SettingsGroup title={t("settings.sky.title")} description={t("settings.sky.description")}>
              <div className="space-y-3 py-4">
                <ThemePicker
                  value={theme}
                  onChange={setTheme}
                  sceneTime={sceneTime}
                  onSceneTimeChange={setSceneTime}
                />
                <p className="m-0 text-small text-fg-2">{t("settings.sky.weatherNote")}</p>
                {!user?.city && <p className="m-0 text-small text-fg-2">{t("settings.sky.addCity")}</p>}
              </div>
            </SettingsGroup>

            {/* Where the menu sits; phones keep it at the bottom. */}
            <SettingsGroup title={t("settings.menu.title")}>
              <SettingsRow
                label={t("settings.menu.position.label")}
                hint={t("settings.menu.position.hint")}
                control={
                  <Segmented
                    label={t("settings.menu.position.label")}
                    options={MENU_POSITIONS.map((value) => ({ value, label: t(`settings.menu.position.${value}`) }))}
                    value={menuPosition}
                    onChange={handleMenuPosition}
                  />
                }
              />
              <SettingsRow
                label={t("settings.menu.clearGlass.label")}
                hint={t("settings.menu.clearGlass.hint")}
                htmlFor="menu-clear-glass"
                control={<Switch id="menu-clear-glass" checked={clearGlass} onCheckedChange={setClearGlass} />}
              />
            </SettingsGroup>
          </>
        );

      case "learning":
        return (
          <>
            <SettingsGroup title={t("settings.learning.flashcards.title")} description={t("settings.learning.flashcards.description")}>
              <ChoiceList
                {...rowText("learning", "srs_new_per_day")}
                options={NEW_WORDS.map((value) => ({
                  value,
                  label: t(`settings.learning.rows.srs_new_per_day.options.${value}`),
                  note: value === 0 ? t("settings.learning.rows.srs_new_per_day.none") : cardsText(target, value),
                }))}
                value={newWords}
                onChange={(v) => editPref("srs_new_per_day", v)}
              />
              <ChoiceList
                {...rowText("learning", "srs_target")}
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
              {stepperRow("learning", { key: "quiz_questions", min: 5, max: 50, step: 5 })}
              <SettingsRow
                {...rowText("learning", "quiz_difficulty")}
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
              {stepperRow("learning", { key: "conjugation_questions", min: 5, max: 50, step: 5 })}
              {stepperRow("learning", { key: "dictation_rounds", min: 1, max: 20, step: 1 })}
            </SettingsGroup>

            <SettingsGroup title={t("settings.learning.coaching.title")} description={t("settings.learning.coaching.description")}>
              {switchRow("coaching_tips")}
              {switchRow("daily_reminder")}
              <SettingsRow
                {...rowText("learning", "correct_chat")}
                htmlFor="pref-correct_chat"
                control={<Switch id="pref-correct_chat" checked={correctChat} onCheckedChange={(v) => edit("correctChat", v)} />}
              />
            </SettingsGroup>

            {savePrefsButton}
          </>
        );

      case "games":
        return (
          <>
            {/* With the section's name on a phone; on a wide screen the list
                names the section and the first panel stands level with it,
                so the line is kept for screen readers there. */}
            <p className="m-0 mb-6 ml-1 text-body text-fg lg:sr-only">{t("settings.games.intro")}</p>
            {GAME_GROUPS.map((game) => (
              <SettingsGroup key={game.key} title={t(`settings.games.groups.${game.key}`)}>
                {game.rows.map((row) => stepperRow("games", row))}
              </SettingsGroup>
            ))}
            {savePrefsButton}
          </>
        );

      case "security":
        return (
          <>
            <SettingsGroup title={t("settings.security.passwordTitle")} description={t("settings.security.passwordDescription")}>
              {/* The password change: a small form, a block inside the panel. */}
              <form onSubmit={handlePasswordChange} className="space-y-4 py-4">
                <div>
                  <label htmlFor="password-current" className={BLOCK_LABEL}>{t("settings.security.currentPassword")}</label>
                  <Input
                    id="password-current"
                    type="password"
                    autoComplete="current-password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="password-new" className={BLOCK_LABEL}>{t("settings.security.newPassword")}</label>
                    <Input
                      id="password-new"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={8}
                    />
                  </div>
                  <div>
                    <label htmlFor="password-confirm" className={BLOCK_LABEL}>{t("settings.security.confirmPassword")}</label>
                    <Input
                      id="password-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                    />
                  </div>
                </div>
                {passwordError && (
                  <p role="alert" className="m-0 flex items-center gap-1.5 text-small text-err">
                    <ErrorIcon mono size={16} />
                    {passwordError}
                  </p>
                )}
                <Button type="submit" disabled={passwordSaving}>
                  {passwordSaving ? t("settings.security.changingPassword") : t("settings.security.changePasswordButton")}
                </Button>
              </form>
            </SettingsGroup>

            <SettingsGroup title={t("settings.security.telegramTitle")} description={t("settings.security.telegramDescription")}>
              <div className="py-4">
                {user?.telegram_id ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-ok-bg px-2.5 py-0.5 text-small font-medium text-ok">
                      {t("settings.security.telegramLinked")}
                    </span>
                    <span className="text-small text-fg-2">
                      {t("settings.security.telegramId")} <code className="rounded-sm bg-(--sheet-fill) px-1.5 py-0.5 font-mono text-small">{user.telegram_id}</code>
                    </span>
                  </div>
                ) : (
                  <p className="m-0 text-small text-fg-2">{withCommand(t("settings.security.telegramNotLinked"), "/start")}</p>
                )}
              </div>
            </SettingsGroup>

            <SettingsGroup title={t("settings.security.documentsTitle")} description={t("settings.security.documentsDescription")}>
              <div className="py-4">
                <Button asChild variant="secondary">
                  <Link to="/documents">{t("settings.security.manageDocuments")}</Link>
                </Button>
              </div>
            </SettingsGroup>

            <SettingsGroup title={t("settings.data.title")} description={t("settings.data.description")}>
              <div className="py-4">
                <DownloadData download={download} />
              </div>
            </SettingsGroup>

            <SettingsGroup
              tone="danger"
              title={t("settings.security.dangerZone")}
              description={t("settings.security.dangerZoneDescription")}
            >
              <div className="space-y-4 py-4">
                <p className="m-0 flex items-start gap-2 text-small font-medium text-err">
                  <WarningIcon mono size={18} className="mt-px shrink-0" />
                  {t("settings.security.deleteAccountWarning")}
                </p>
                <DeleteAccount download={download} />
              </div>
            </SettingsGroup>
          </>
        );

      case "memory":
        return <MemorySection />;

      case "mode":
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
