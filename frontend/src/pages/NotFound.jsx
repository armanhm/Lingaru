import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageState } from "../components/patterns";
import { Button } from "../components/ui";

// An unknown path, outside the shell and on the sky (App.jsx declares
// <Surface sky>): one empty state with a way home, in the page's own main.
export default function NotFound() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-[32rem]">
        <h1 className="sr-only">{t("common.notFoundTitle")}</h1>
        <PageState
          kind="empty"
          message={t("common.notFound")}
          action={
            /* /today, not "/": in agentic mode "/" leads to the Assistant. */
            <Button asChild variant="secondary">
              <Link to="/today">{t("common.backToToday")}</Link>
            </Button>
          }
        />
      </div>
    </main>
  );
}
