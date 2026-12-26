import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";

/** The preferences of Learning and Games: one form, one save, with a button in each. */
export function usePrefsForm({ form, edit, editPref, markSaved }) {
  const { t } = useTranslation();
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const { prefs, correctChat } = form;
  const [prefsSaving, setPrefsSaving] = useState(false);

  const handlePrefsSave = async () => {
    setPrefsSaving(true);
    try {
      // `prefs` has only the keys this form owns: the server merges preferences,
      // so a stale tab never sends back an old menu_position or today_widgets.
      await client.patch("/users/me/", { preferences: prefs, correct_chat_messages: correctChat });
      markSaved({ prefs, correctChat });
      await refreshUser()?.catch?.(() => {}); // saved, whether or not it can be read again
      showToast(t("settings.prefs.savedToast"), "success");
    } catch {
      showToast(t("settings.prefs.errorToast"), "error");
    } finally {
      setPrefsSaving(false);
    }
  };

  return { prefs, correctChat, edit, editPref, prefsSaving, handlePrefsSave };
}
