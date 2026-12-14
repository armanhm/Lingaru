import { Suspense, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "./ui";
import { LearningLanguageFlag } from "./ui/LearningLanguageFlag";
import OnboardingModal from "./OnboardingModal";
import PageErrorBoundary from "./PageErrorBoundary";
import GlassMenu, { MENU_CLEARANCE } from "./shell/GlassMenu";
import DictionarySearch from "./shell/DictionarySearch";
import { normalisePath, onGlassSheet } from "./shell/places";

// The routed page. Pages load on demand, so one quiet line stands in until
// the chunk arrives; the shell around it stays put. A page that cannot load
// or render shows one sentence and Reload instead of a blank screen.
function PageOutlet() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary resetKey={pathname}>
      <Suspense
        fallback={
          <p role="status" className="py-16 text-center text-small text-fg-2">
            {t("common.loading")}
          </p>
        }
      >
        <Outlet />
      </Suspense>
    </PageErrorBoundary>
  );
}

/*
 * The app shell over the sky (SkyBackdrop, drawn behind everything): a top
 * row with the wordmark and the dictionary search, the routed page, and the
 * floating glass menu. Nothing here paints an opaque fill, so the sky shows.
 * Redesigned pages (the four hubs and Today) sit on the sky; every other page
 * sits on one large glass sheet, inside which it keeps the column or fills
 * the sheet as its route says (App.jsx, ColumnPage).
 */
export default function Layout() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const mainRef = useRef(null);

  // The Assistant has its own full-height region with a sticky header and
  // composer, so its sheet fills the height and the page scrolls inside it.
  const fullHeight = normalisePath(pathname) === "/assistant";
  const sheeted = onGlassSheet(pathname);

  const skipToContent = (e) => {
    e.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <>
      <div className="flex h-dvh flex-col overflow-hidden">
        <a
          href="#main-content"
          onClick={skipToContent}
          className={cx(
            "sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60]",
            "focus:glass-sheet focus:rounded-full focus:px-4 focus:py-2",
            "focus:text-small focus:font-medium focus:text-fg",
            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
          )}
        >
          {t("layout.skipToContent")}
        </a>

        <header className="flex shrink-0 items-center justify-between gap-2 px-3 pt-3 sm:px-5">
          <div className="flex min-w-0 items-center">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center rounded-full px-2 text-h3 text-fg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
            >
              Lingaru
            </Link>
            {user && <LearningLanguageFlag language={user.target_language} />}
          </div>
          <DictionarySearch />
        </header>

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className={cx(
            "min-h-0 flex-1 focus:outline-hidden",
            fullHeight ? "flex flex-col overflow-hidden" : "overflow-y-auto",
            MENU_CLEARANCE,
          )}
        >
          {sheeted ? (
            <div className={cx("mx-auto w-full max-w-7xl px-2 pt-2 sm:px-4 sm:pt-3", fullHeight && "min-h-0 flex-1")}>
              <div className={cx("glass-sheet rounded-panel overflow-clip", fullHeight && "h-full")}>
                <PageOutlet />
              </div>
            </div>
          ) : (
            <PageOutlet />
          )}
        </main>
      </div>

      <GlassMenu />

      {/* First-time onboarding: shows when the user is logged in but has
         no mode set yet. Existing users were backfilled to "general" by
         a data migration so they don't see this on next login. */}
      {user && !user.mode && <OnboardingModal />}
    </>
  );
}
