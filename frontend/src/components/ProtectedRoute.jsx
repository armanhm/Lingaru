import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { Button } from "./ui";

export default function ProtectedRoute({ children }) {
  const { user, loading, bootFailed, retrying, retryFailed, retryBoot, logout } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-surface-500">{t("common.loading")}</p>
      </div>
    );
  }

  // The server could not be reached while the session was being restored:
  // the tokens are kept, so the learner can try again (AuthContext also
  // tries again when the device comes back online) or sign in with another
  // account. The notice stays mounted during a retry, so focus stays on
  // Retry; the button is only marked busy, never disabled, for that reason.
  if (!user && bootFailed) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p role="alert" className="m-0 mb-4 text-body text-fg">{t("auth.unreachable")}</p>
        <div className="flex flex-col items-center gap-2">
          <Button
            variant="secondary"
            aria-disabled={retrying ? "true" : undefined}
            aria-busy={retrying ? "true" : undefined}
            onClick={() => {
              if (!retrying) retryBoot();
            }}
          >
            {t("common.retry")}
          </Button>
          <Button variant="quiet" onClick={logout}>
            {t("auth.otherAccount")}
          </Button>
        </div>
        {/* A polite live region (role status), outside the alert and always
            mounted, so only this line is announced when it fills. */}
        <p role="status" className="m-0 mt-3 min-h-5 text-small text-fg-2">
          {retryFailed ? t("auth.stillUnreachable") : ""}
        </p>
      </div>
    );
  }

  // Login sends the learner back here once signed in (lib/returnPath.js).
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}
