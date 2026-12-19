import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { Button } from "./ui";

export default function ProtectedRoute({ children }) {
  const { user, loading, bootFailed, retryBoot } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-surface-500">Loading...</p>
      </div>
    );
  }

  // The server could not be reached while the session was being restored:
  // the tokens are kept, so the learner can try again instead of signing in.
  if (!user && bootFailed) {
    return (
      <div role="alert" className="mx-auto max-w-md py-16 text-center">
        <p className="m-0 mb-4 text-body text-fg">{t("auth.unreachable")}</p>
        <Button variant="secondary" onClick={() => retryBoot()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  // Login sends the learner back here once signed in (lib/returnPath.js).
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}
