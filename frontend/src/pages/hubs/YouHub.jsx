import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { HubPage } from "../../components/shell/HubPage";

/**
 * The You place: progress, the TCF report, mistakes, notes, settings (the
 * account, the sky, the mode and the language) and Log out, which the old
 * user menu held.
 */
export default function YouHub() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <HubPage
      place="you"
      actions={{
        logout: () => {
          logout();
          navigate("/login");
        },
      }}
    />
  );
}
