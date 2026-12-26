import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";

/** The language to learn: changed in a dialog (LanguageSwitchDialog), never edited in the form. */
export function useLanguageSwitch() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const targetLanguage = user?.target_language || "fr";
  const [pendingLanguage, setPendingLanguage] = useState(null);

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

  return { targetLanguage, pendingLanguage, handleTargetLanguageChange, confirmLanguageSwitch, cancelLanguageSwitch };
}
