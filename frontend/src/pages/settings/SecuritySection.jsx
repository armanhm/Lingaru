import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { Button, Input } from "../../components/ui";
import { SettingsGroup } from "../../components/patterns/settings";
import { DeleteAccount } from "../../components/settings/DeleteAccount";
import { DownloadData } from "../../components/settings/DownloadData";
import { ErrorIcon, WarningIcon } from "../../components/icons";

// A label above a field inside a block (the password change).
const BLOCK_LABEL = "mb-1.5 block text-small font-medium text-fg";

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

// Security: the password, Telegram, the documents, the learner's data and the
// end of the account. `form` is usePasswordForm; `download` is useDataDownload,
// one download for its group and the delete dialog.
export default function SecuritySection({ form, download }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { oldPassword, setOldPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword } = form;
  const { passwordSaving, passwordError, handlePasswordChange } = form;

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
}
