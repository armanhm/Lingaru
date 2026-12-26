import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";

/** The mode and the current level, saved together. */
export function useModeForm({ form, edit, markSaved }) {
  const { t } = useTranslation();
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const { mode, proficiency } = form;
  const [modeSaving, setModeSaving] = useState(false);

  const handleModeSave = async () => {
    setModeSaving(true);
    try {
      await client.patch("/users/me/", { mode, proficiency_level: proficiency });
      markSaved({ mode, proficiency });
      await refreshUser()?.catch?.(() => {}); // saved, whether or not it can be read again
      showToast(t(`modes.${mode}.title`), "success");
    } catch {
      showToast(t("settings.mode.errorToast"), "error");
    } finally {
      setModeSaving(false);
    }
  };

  return { mode, proficiency, edit, modeSaving, handleModeSave };
}
