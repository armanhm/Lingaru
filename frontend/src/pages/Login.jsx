import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { Cover, CoverButton, CoverField, CoverLink, COVER_ERROR_ID } from "../components/ui/Cover";

export default function Login() {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [failures, setFailures] = useState(0); // bumps on every failed submit
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
      navigate("/");
    } catch (err) {
      // Surface the server's message when it's specific (e.g. account
      // pending approval), otherwise fall back to a generic line. A string
      // body is shown only when it is short plain text, not an HTML error
      // page from a proxy.
      const data = err?.response?.data;
      const plain = typeof data === "string" && data.length <= 200 && !data.trimStart().startsWith("<");
      const msg = (typeof data?.detail === "string" && data.detail)
        || (plain ? data : null)
        || t("auth.invalidCredentials");
      setError(msg);
      setFailures((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const invalid = Boolean(error);
  const describedBy = error ? COVER_ERROR_ID : undefined;

  return (
    <Cover
      tagline={t("auth.tagline")}
      documentTitle={t("auth.signInPageTitle")}
      error={error}
      errorKey={failures}
      footer={
        <>
          {t("auth.newHere")} <CoverLink to="/register">{t("auth.startANotebook")}</CoverLink>
        </>
      }
    >
      <form onSubmit={handleSubmit}>
        <CoverField
          id="login-username"
          label={t("auth.username")}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          invalid={invalid}
          describedBy={describedBy}
          required
          autoFocus
        />
        <CoverField
          id="login-password"
          label={t("auth.password")}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          invalid={invalid}
          describedBy={describedBy}
          required
        />
        <CoverButton disabled={loading} aria-busy={loading ? "true" : undefined}>
          {loading ? t("auth.loggingIn") : t("auth.openNotebook")}
        </CoverButton>
      </form>
    </Cover>
  );
}
