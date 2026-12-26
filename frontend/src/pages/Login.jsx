import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { dropDeletedNote, hasDeletedNote } from "../lib/deletedNote";
import { returnPath } from "../lib/returnPath";
import { AuthPanel, AuthLink } from "../components/auth/AuthPanel";
import { AUTH_ERROR_ID, NOTICE_ID } from "../components/auth/authIds";
import { SettingsRow, SETTINGS_FIELD } from "../components/patterns/settings";
import { Button, Input } from "../components/ui";
import { serverText } from "../lib/serverText";

export default function Login() {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [failures, setFailures] = useState(0); // bumps on every failed submit
  const [loading, setLoading] = useState(false);
  const { login, deleted: deletedNow } = useAuth();
  // Said once from the note. While the app itself still knows, the note stays: a
  // full page load may be on its way (api/client.js), and the next page needs it.
  const [noted] = useState(hasDeletedNote);
  const deleted = deletedNow || noted;
  useEffect(() => {
    if (!deletedNow) dropDeletedNote();
  }, [deletedNow]);
  const navigate = useNavigate();
  const location = useLocation();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
      // Back to the page the learner asked for, when it is safe: the router
      // state from ProtectedRoute first, then ?next from the client's forced
      // sign-out (api/client.js).
      const next = new URLSearchParams(location.search).get("next");
      // After a deletion that page was the old account's: the next learner starts at home.
      navigate(returnPath(deleted ? null : location.state?.from ?? next), { replace: true });
    } catch (err) {
      // Surface the server's message when it's specific (e.g. account
      // pending approval), otherwise fall back to a generic line. A string
      // body is shown only when it is short plain text, not an HTML error
      // page from a proxy.
      const data = err?.response?.data;
      const plain = typeof data === "string" && data.length <= 200 && !data.trimStart().startsWith("<");
      const msg = serverText(data?.detail)
        || (plain ? serverText(data) : "")
        || t("auth.invalidCredentials");
      setError(msg);
      setFailures((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const invalid = Boolean(error);
  const describedBy = error ? AUTH_ERROR_ID : undefined;
  // The field with the focus reads the notice out: a line that is there from
  // the start is not announced by itself.
  const usernameDescribedBy = describedBy ?? (deleted ? NOTICE_ID : undefined);

  return (
    <AuthPanel
      heading={t("auth.signInTitle")}
      tagline={t("auth.tagline")}
      documentTitle={t("auth.signInPageTitle")}
      error={error}
      errorKey={failures}
      notice={deleted ? t("auth.accountDeleted") : null}
      footer={
        <>
          {t("auth.newHere")} <AuthLink to="/register">{t("auth.startANotebook")}</AuthLink>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="divide-y divide-line">
        <SettingsRow
          label={t("auth.username")}
          htmlFor="login-username"
          control={
            <Input
              id="login-username"
              className={SETTINGS_FIELD}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={invalid || undefined}
              aria-describedby={usernameDescribedBy}
              required
              autoFocus
            />
          }
        />
        <SettingsRow
          label={t("auth.password")}
          htmlFor="login-password"
          control={
            <Input
              id="login-password"
              type="password"
              className={SETTINGS_FIELD}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              required
            />
          }
        />
        <div className="py-4">
          <Button type="submit" className="w-full" disabled={loading} aria-busy={loading ? "true" : undefined}>
            {loading ? t("auth.loggingIn") : t("auth.openNotebook")}
          </Button>
        </div>
      </form>
    </AuthPanel>
  );
}
