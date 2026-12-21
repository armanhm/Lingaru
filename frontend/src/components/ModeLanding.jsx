import { Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { landingRouteForMode } from "../lib/modeConfig";

/**
 * The "/" index route leads to the learner's landing page:
 *   general and exam → /today
 *   agentic          → /assistant (inside Ask)
 *
 * A learner mid-onboarding (no mode yet) stays here, on the sky under the
 * onboarding modal: once they pick, refreshUser() sets user.mode and this
 * leads them to their mode's landing page.
 */
export default function ModeLanding() {
  const { user } = useAuth();
  if (!user?.mode) return null;
  return <Navigate to={landingRouteForMode(user.mode)} replace />;
}
