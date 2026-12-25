import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteMyAccount } from "../../api/account";
import { useAuth } from "../../contexts/AuthContext";
import { WarningIcon } from "../icons";
import { Button, Dialog, Field, Input } from "../ui";
import { DownloadData } from "./DownloadData";

const GOES = ["account", "learning", "texts", "files", "telegram"];
const STAYS = ["audio", "backups"];

function List({ title, items }) {
  return (
    <>
      <h3 className="m-0 mt-4 text-body font-semibold text-fg">{title}</h3>
      <ul className="m-0 mt-1 list-disc space-y-1 pl-5 text-small text-fg-2">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </>
  );
}

/**
 * The Danger zone's action. Two steps in one dialog: what goes and what stays,
 * with the download once more, then the password. An account without a password
 * types its user name. A staff account is told that it cannot be deleted here.
 */
export function DeleteAccount({ download }) {
  const { t } = useTranslation();
  const { user, accountDeleted } = useAuth();
  const [step, setStep] = useState(null); // null, "list" or "confirm"
  const [typed, setTyped] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const field = useRef(null);
  const next = useRef(null);
  const cameBack = useRef(false);

  // The button that was pressed is gone after each step: the focus goes to
  // what comes next, never back to the page.
  useEffect(() => {
    if (step === "confirm") field.current?.focus();
    if (step === "list" && cameBack.current) next.current?.focus();
    cameBack.current = step === "confirm";
  }, [step]);

  if (user?.is_staff) {
    return <p className="m-0 text-small text-fg-2">{t("settings.deleteAccount.staff")}</p>;
  }

  const withPassword = user?.has_password !== false;
  const downloading = download.state === "running";
  const noCopy = download.state === "failed" || download.state === "limited";

  const close = () => {
    if (busy) return;
    setStep(null);
    setTyped("");
    setError(null);
  };

  const refusal = (err) => {
    const { status, data, headers } = err?.response ?? {};
    if (status === 429) {
      const minutes = Math.ceil(Number(headers?.["retry-after"]) / 60) || 60;
      return t("settings.deleteAccount.tooMany", { count: minutes });
    }
    if (status === 403) return t("settings.deleteAccount.staff");
    if (status === 400) return t(`settings.deleteAccount.${data?.code === "wrong_username" ? "wrongUsername" : "wrongPassword"}`);
    return t("settings.deleteAccount.failed");
  };

  const confirm = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteMyAccount(withPassword ? { password: typed } : { username: typed });
    } catch (err) {
      const { status, data } = err?.response ?? {};
      if (status === 401 && data?.code === "user_not_found") {
        // Already gone: a try before did work and its answer was lost. Any other
        // 401 is about the session only, and says nothing of the account.
        accountDeleted();
        return;
      }
      setError(refusal(err));
      setBusy(false);
      field.current?.focus();
      return;
    }
    // Signs out here; every other device loses its access at its next request.
    accountDeleted();
  };

  return (
    <>
      <Button variant="danger" onClick={() => setStep("list")}>{t("settings.deleteAccount.button")}</Button>
      <Dialog
        open={step !== null}
        onOpenChange={(open) => { if (!open) close(); }}
        title={t(step === "confirm" ? "settings.deleteAccount.confirmTitle" : "settings.deleteAccount.title")}
        description={t(step === "confirm" ? "settings.deleteAccount.confirmBody" : "settings.deleteAccount.body")}
        footer={
          step === "confirm" ? (
            <>
              <Button variant="quiet" onClick={() => { setStep("list"); setTyped(""); setError(null); }} disabled={busy}>
                {t("common.back")}
              </Button>
              <Button type="submit" form="delete-account" variant="danger" loading={busy} className="max-w-full whitespace-normal">
                {t("settings.deleteAccount.confirmButton")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="quiet" onClick={close}>{t("common.cancel")}</Button>
              <Button ref={next} variant="danger" onClick={() => setStep("confirm")} disabled={downloading}>
                {t("settings.deleteAccount.next")}
              </Button>
            </>
          )
        }
      >
        {step === "confirm" ? (
          <form id="delete-account" onSubmit={confirm} className="space-y-4 p-1">
            <p className="m-0 flex items-start gap-2 text-small font-medium text-err">
              <WarningIcon mono size={18} className="mt-px shrink-0" />
              {t("settings.deleteAccount.noUndo")}
            </p>
            {noCopy && <p className="m-0 text-small text-fg">{t("settings.deleteAccount.noCopy")}</p>}
            <Field
              label={withPassword ? t("settings.security.currentPassword") : t("settings.deleteAccount.typeUsername", { username: user?.username })}
              error={error}
            >
              <Input
                ref={field}
                type={withPassword ? "password" : "text"}
                autoComplete={withPassword ? "current-password" : "off"}
                autoCapitalize="none"
                spellCheck={false}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                readOnly={busy}
                required
              />
            </Field>
          </form>
        ) : (
          // First to get the focus, and scrolled with the arrow keys: on a small
          // screen the first button is below what is in sight.
          <div
            role="group"
            aria-label={t("settings.deleteAccount.title")}
            tabIndex={0}
            className="rounded-md p-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <List title={t("settings.deleteAccount.goesTitle")} items={GOES.map((key) => t(`settings.deleteAccount.goes.${key}`))} />
            <List title={t("settings.deleteAccount.staysTitle")} items={STAYS.map((key) => t(`settings.deleteAccount.stays.${key}`))} />
            <p className="m-0 mt-4 mb-2 text-small text-fg">{t("settings.deleteAccount.copyFirst")}</p>
            <DownloadData download={download} />
          </div>
        )}
      </Dialog>
    </>
  );
}
