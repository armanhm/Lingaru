import { Navigate, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { SettingsLayout } from "../components/patterns/settings";
import { useAccountForm } from "../components/settings/useAccountForm";
import { useDataDownload } from "../components/settings/useDataDownload";
import AppearanceSection from "./settings/AppearanceSection";
import GamesSection from "./settings/GamesSection";
import LanguageSwitchDialog from "./settings/LanguageSwitchDialog";
import LearningSection from "./settings/LearningSection";
import MemorySection from "./settings/MemorySection";
import ModeSection from "./settings/ModeSection";
import ProfileSection from "./settings/ProfileSection";
import SecuritySection from "./settings/SecuritySection";
import { useInterfaceLanguage } from "./settings/useInterfaceLanguage";
import { useLanguageSwitch } from "./settings/useLanguageSwitch";
import { useMemoryForm } from "./settings/useMemoryForm";
import { useMenuPlace } from "./settings/useMenuPlace";
import { useModeForm } from "./settings/useModeForm";
import { usePasswordForm } from "./settings/usePasswordForm";
import { usePrefsForm } from "./settings/usePrefsForm";
import { useProfileForm } from "./settings/useProfileForm";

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

/*
 * Settings: the address chooses the section (pages/settings/<Name>Section.jsx).
 *
 * Only the chosen section is mounted, so each section's form is a hook called
 * here: unsaved edits, an error and a save in flight are still there when the
 * learner opens another section and comes back.
 */
export default function Settings() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { section } = useParams();
  const location = useLocation();

  // Every field that waits for a Save button, in all sections: saving one
  // section never resets what is typed in another.
  const account = useAccountForm(user);
  const learning = useLanguageSwitch();
  const profile = useProfileForm(account, learning.targetLanguage);
  const ui = useInterfaceLanguage();
  const menu = useMenuPlace();
  const prefs = usePrefsForm(account);
  const password = usePasswordForm();
  const memory = useMemoryForm();
  const mode = useModeForm(account);
  // The learner's data as a file: one download for its group and the delete dialog.
  const download = useDataDownload();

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
        return <MemorySection form={memory} />;
      case "mode":
        return <ModeSection form={mode} />;
      default:
        return <ProfileSection form={profile} learning={learning} ui={ui} />;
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

      <LanguageSwitchDialog learning={learning} />
    </>
  );
}
