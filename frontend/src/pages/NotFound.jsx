import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface-50 dark:bg-surface-900 px-4">
      <div className="text-center animate-fade-in-up">
        <span className="text-7xl font-extrabold text-gradient-primary">404</span>
        <p className="text-lg font-medium text-surface-600 dark:text-surface-400 mt-3 mb-6">
          {t("common.notFound")}
        </p>
        {/* /today, not "/": in agentic mode "/" leads to the Assistant. */}
        <Link to="/today" className="btn-primary btn-lg">
          {t("common.backToToday")}
        </Link>
      </div>
    </div>
  );
}
