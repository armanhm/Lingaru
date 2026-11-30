import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { Cover, CoverButton, CoverField, CoverLink, COVER_ERROR_ID } from "../components/ui/Cover";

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
      // log the user in. Show a confirmation on the cover instead.
      const res = await register(form.username, form.email, form.password, form.passwordConfirm);
      setPending({ username: res?.username || form.username, email: res?.email || form.email });
    } catch (err) {
      // Field errors come as an object of lists; anything else (no body, a
      // plain string, an HTML error page from a proxy) gets the generic line.
      const data = err.response?.data;
      const messages =
        data && typeof data === "object" ? Object.values(data).flat().filter((m) => typeof m === "string").join(" ") : "";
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
      <Cover tagline={t("auth.tagline")} documentTitle={t("auth.pendingPageTitle")}>
        <h2 className="m-0 font-editorial text-[25px] leading-8 font-normal text-(--cover-ink)">
          {t("auth.pendingTitle")}
        </h2>
        <p className="mt-2 text-[15px] leading-6">{t("auth.pendingBody", { username: pending.username })}</p>
        <p className="mt-3 text-[14px] leading-5">{t("auth.pendingEmail", { email: pending.email })}</p>
        <p className="mt-3 mb-4 text-[14px] leading-5">{t("auth.pendingNote")}</p>
        <CoverLink to="/login" block className="mb-2">
          {t("auth.backToSignIn")}
        </CoverLink>
      </Cover>
    );
  }

  const field = (name) => ({
    id: `register-${name}`,
    name,
    value: form[name],
    onChange: handleChange,
    invalid: invalid.includes(name),
    describedBy: invalid.includes(name) ? COVER_ERROR_ID : undefined,
    required: true,
  });

  return (
    <Cover
      tagline={t("auth.tagline")}
      documentTitle={t("auth.registerPageTitle")}
      error={error}
      errorKey={failures}
      footer={
        <>
          {t("auth.haveOne")} <CoverLink to="/login">{t("auth.openIt")}</CoverLink>
        </>
      }
    >
      <form onSubmit={handleSubmit}>
        <CoverField
          {...field("username")}
          label={t("auth.username")}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
        />
        <CoverField {...field("email")} label={t("auth.email")} type="email" autoComplete="email" />
        <CoverField
          {...field("password")}
          label={t("auth.newPassword")}
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        <CoverField
          {...field("passwordConfirm")}
          label={t("auth.confirmPassword")}
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        <CoverButton disabled={loading} aria-busy={loading ? "true" : undefined}>
          {loading ? t("auth.creatingAccount") : t("auth.startNotebook")}
        </CoverButton>
      </form>
    </Cover>
  );
}
