import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { AuthPanel, AuthLink } from "../components/auth/AuthPanel";
import { AUTH_ERROR_ID } from "../components/auth/authIds";
import { SettingsRow, SETTINGS_FIELD } from "../components/patterns/settings";
import { Button, Input } from "../components/ui";
import { serverText } from "../lib/serverText";

// The API's field names, for marking the fields a server message is about.
const API_FIELDS = {
  username: "username",
  email: "email",
  password: "password",
  password_confirm: "passwordConfirm",
};

export default function Register() {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    passwordConfirm: "",
  });
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState([]); // form keys the error is about
  const [failures, setFailures] = useState(0); // bumps on every failed submit
  const [pending, setPending] = useState(null); // { username, email } once submitted
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const fail = (message, fields) => {
    setError(message);
    setInvalid(fields);
    setFailures((n) => n + 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInvalid([]);
    if (form.password !== form.passwordConfirm) {
      fail(t("auth.passwordsDontMatch"), ["password", "passwordConfirm"]);
      return;
    }
    setLoading(true);
    try {
      // New accounts land in a "pending admin approval" state, we don't
      // log the user in. Show a confirmation in the panel instead.
      const res = await register(form.username, form.email, form.password, form.passwordConfirm);
      setPending({ username: res?.username || form.username, email: res?.email || form.email });
    } catch (err) {
      // Field errors come as an object of lists; anything else (no body, a
      // plain string, an HTML error page from a proxy) gets the generic line.
      const data = err.response?.data;
      const messages =
        data && typeof data === "object" ? Object.values(data).flat().map(serverText).filter(Boolean).join(" ") : "";
      if (messages) {
        fail(messages, Object.keys(data).map((key) => API_FIELDS[key]).filter(Boolean));
      } else {
        fail(t("auth.registerFailed"), []);
      }
    } finally {
      setLoading(false);
    }
  };

  if (pending) {
    return (
      <AuthPanel
        heading={t("auth.pendingTitle")}
        tagline={t("auth.tagline")}
        documentTitle={t("auth.pendingPageTitle")}
      >
        <div className="space-y-3 py-4 break-words">
          <p className="m-0 text-body text-fg">{t("auth.pendingBody", { username: pending.username })}</p>
          <p className="m-0 text-small text-fg-2">{t("auth.pendingEmail", { email: pending.email })}</p>
          <p className="m-0 text-small text-fg-2">{t("auth.pendingNote")}</p>
        </div>
        <div className="py-4">
          <Button asChild variant="secondary" className="w-full">
            <Link to="/login">{t("auth.backToSignIn")}</Link>
          </Button>
        </div>
      </AuthPanel>
    );
  }

  // One field of the form, as a row: its label beside it (under it on a
  // phone), marked invalid when the error is about it.
  const field = (name, label, inputProps) => {
    const id = `register-${name}`;
    const bad = invalid.includes(name);
    return (
      <SettingsRow
        label={label}
        htmlFor={id}
        control={
          <Input
            id={id}
            name={name}
            className={SETTINGS_FIELD}
            value={form[name]}
            onChange={handleChange}
            aria-invalid={bad || undefined}
            aria-describedby={bad ? AUTH_ERROR_ID : undefined}
            required
            {...inputProps}
          />
        }
      />
    );
  };

  return (
    <AuthPanel
      heading={t("auth.registerTitle")}
      tagline={t("auth.tagline")}
      documentTitle={t("auth.registerPageTitle")}
      error={error}
      errorKey={failures}
      footer={
        <>
          {t("auth.haveOne")} <AuthLink to="/login">{t("auth.openIt")}</AuthLink>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="divide-y divide-line">
        {field("username", t("auth.username"), {
          autoComplete: "username",
          autoCapitalize: "none",
          spellCheck: false,
          autoFocus: true,
        })}
        {field("email", t("auth.email"), { type: "email", autoComplete: "email" })}
        {field("password", t("auth.newPassword"), {
          type: "password",
          autoComplete: "new-password",
          minLength: 8,
        })}
        {field("passwordConfirm", t("auth.confirmPassword"), {
          type: "password",
          autoComplete: "new-password",
          minLength: 8,
        })}
        <div className="py-4">
          <Button type="submit" className="w-full" disabled={loading} aria-busy={loading ? "true" : undefined}>
            {loading ? t("auth.creatingAccount") : t("auth.startNotebook")}
          </Button>
        </div>
      </form>
    </AuthPanel>
  );
}
