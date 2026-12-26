import { useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useToast } from "../../contexts/ToastContext";
import { serverText } from "../../lib/serverText";

/** The password change of Security. */
export function usePasswordForm() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState(null);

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
        serverText(err.response?.data?.old_password) ||
        serverText(err.response?.data?.new_password) ||
        serverText(err.response?.data?.detail) ||
        t("settings.security.passwordErrorFallback");
      setPasswordError(detail);
    } finally {
      setPasswordSaving(false);
    }
  };

  return {
    oldPassword,
    setOldPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    passwordSaving,
    passwordError,
    handlePasswordChange,
  };
}
