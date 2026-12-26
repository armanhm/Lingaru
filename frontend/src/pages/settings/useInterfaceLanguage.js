import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";

/*
 * UI language (en / fr). Stored on the user, applied via LanguageProvider. It
 * saves at once: what was picked shows until the account is read again.
 */
export function useInterfaceLanguage() {
  const { t, i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const [pickedLanguage, setPickedLanguage] = useState(null);
  const [uiLanguageSaving, setUiLanguageSaving] = useState(false);
  const uiLanguage =
    (pickedLanguage?.user === user && pickedLanguage.language) ||
    user?.ui_language ||
    i18n.language?.split("-")[0] ||
    "en";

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
      // language they learn (useLanguageSwitch).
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

  return { uiLanguage, uiLanguageSaving, handleLanguageChange };
}
