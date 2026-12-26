import { useState } from "react";
import { useTranslation } from "react-i18next";
import { changePassword } from "../../api/users";
import { useToast } from "../../contexts/ToastContext";
import { errorText } from "../../lib/serverText";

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
      await changePassword(oldPassword, newPassword);
      showToast(t("settings.security.passwordChangedToast"), "success");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPasswordError(errorText(err, "old_password", "new_password") || t("settings.security.passwordErrorFallback"));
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
