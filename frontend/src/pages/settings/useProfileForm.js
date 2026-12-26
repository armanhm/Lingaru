import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { serverText } from "../../lib/serverText";

/** The account form of Profile. */
export function useProfileForm({ form, saved, edit, markSaved }, targetLanguage) {
  const { t } = useTranslation();
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const { username, email, dailyGoal, targetLevel, city, timezone, tcfTarget, tcfDate } = form;
  const [profileSaving, setProfileSaving] = useState(false);
  const [cityError, setCityError] = useState(null);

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
        serverText(err.response?.data?.username) ||
        serverText(err.response?.data?.email) ||
        serverText(err.response?.data?.detail) ||
        t("settings.profile.errorFallback");
      showToast(detail, "error");
    } finally {
      setProfileSaving(false);
    }
  };

  return { fields: form, edit, profileSaving, cityError, handleProfileSave };
}
