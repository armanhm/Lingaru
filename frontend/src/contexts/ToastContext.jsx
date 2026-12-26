import { createContext, useContext, useState, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SuccessIcon, ErrorIcon, WarningIcon, InfoIcon, CloseIcon } from "../components/icons";

const ToastContext = createContext(null);

const DEFAULT_DURATIONS = {
  success: 2800,
  info:    3000,
  warn:    4000,
  warning: 4000,
  error:   5000, // errors need reading time
};

const TYPE_STYLES = {
  success: { icon: SuccessIcon, color: "text-ok" },
  error: { icon: ErrorIcon, color: "text-err" },
  warn: { icon: WarningIcon, color: "text-warn" },
  warning: { icon: WarningIcon, color: "text-warn" },
  info: { icon: InfoIcon, color: "text-accent" },
};

let toastId = 0;

// Shared with the message of a new badge (components/BadgeMoment.jsx).
export const TOAST_CARD =
  "pointer-events-auto flex min-w-[280px] max-w-md items-start gap-3 rounded-2xl border border-line bg-card py-2 pl-4 pr-1 shadow-card-elevated";

export function ToastClose({ onClick }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("common.dismissNotification")}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-fg-3 transition-colors duration-150 ease-out hover:bg-canvas hover:text-fg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card"
    >
      <CloseIcon mono size={16} />
    </button>
  );
}

// Paper toast: bordered card with the one overlay shadow. Errors are
// assertive (role="alert"); everything else is announced politely by the
// status region that contains it.
function ToastItem({ message, type, onDismiss }) {
  const { icon: Icon, color } = TYPE_STYLES[type] || TYPE_STYLES.info;
  return (
    <div className={TOAST_CARD}>
      <Icon mono size={20} className={`mt-3 shrink-0 ${color}`} />
      <p aria-hidden="true" className="min-w-0 flex-1 py-3 text-small font-medium text-fg">
        {message}
      </p>
      <ToastClose onClick={onDismiss} />
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef({});
  // Where a richer message puts its card and its spoken text, through a portal:
  // one stack on the screen, one polite region for a screen reader.
  const [cardSlot, setCardSlot] = useState(null);
  const [statusSlot, setStatusSlot] = useState(null);

  const removeToast = useCallback((id) => {
    clearTimeout(timersRef.current[id]);
    delete timersRef.current[id];
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message, type = "success", duration) => {
      const id = ++toastId;
      setToasts((prev) => [...prev, { id, message, type }]);
      const finalDuration = duration ?? DEFAULT_DURATIONS[type] ?? 3000;
      timersRef.current[id] = setTimeout(() => removeToast(id), finalDuration);
      return id;
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, cardSlot, statusSlot }}>
      {children}
      {/* Bottom-right stack, never on the very edge (in an exercise there is no menu to clear). Visible stack: not a live region, so nothing is announced twice. The
          message text is aria-hidden here; the always-mounted sr-only regions
          below carry what screen readers announce, once per toast. */}
      <div
        data-paper-toasts=""
        className="fixed bottom-[max(1rem,var(--menu-clearance))] right-4 z-100 flex flex-col gap-2 pointer-events-none max-w-[calc(100vw-2rem)]"
      >
        {toasts.map((toast) => (
          <ToastItem
            key={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={() => removeToast(toast.id)}
          />
        ))}
        <div ref={setCardSlot} className="contents" />
      </div>
      <div role="status" aria-live="polite" aria-atomic="false" className="sr-only">
        <div ref={setStatusSlot} />
        {toasts
          .filter((t) => t.type !== "error")
          .map((t) => (
            <p key={t.id}>{t.message}</p>
          ))}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="false" className="sr-only">
        {toasts
          .filter((t) => t.type === "error")
          .map((t) => (
            <p key={t.id}>{t.message}</p>
          ))}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook lives beside its provider; an edit here only reloads the page in dev
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
