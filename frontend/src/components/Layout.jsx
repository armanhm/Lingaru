import { Suspense, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "./ui";
import { LearningLanguageFlag } from "./ui/LearningLanguageFlag";
import OnboardingModal from "./OnboardingModal";
import PageErrorBoundary from "./PageErrorBoundary";
import GlassMenu from "./shell/GlassMenu";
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
 * sits on one large sheet (page-sheet), inside which it keeps the column or
 * fills the sheet as its route says (App.jsx, ColumnPage). The scroll area
 * reaches the bottom of the screen, so the page scrolls on behind the glass
 * menu; its content ends with --menu-clearance of padding, so the last of it
 * can scroll above the menu. A soft fade, drawn in the sky's ground colour
 * by a fixed strip that is no ancestor of the page (a mask on main would
 * also mask the pages' fixed overlays), softens the bottom edge. The top
 * edge, where content scrolls up under the header, gets the same kind of
 * strip in the sky's colour there (scroll-fade-top), hung from the bottom of
 * the header: beside main, never around it.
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

        <header className="relative flex shrink-0 items-center justify-between gap-2 px-3 pt-3 sm:px-5">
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
          {/* The fade at the top edge of the scroll area, over the page. Its
             height is in TodayRail's sticky gap, so a stuck rail clears it. */}
          <div
            aria-hidden="true"
            data-scroll-fade-top=""
            className="scroll-fade-top pointer-events-none absolute inset-x-0 top-full z-20 h-5"
          />
        </header>

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className={cx(
            "min-h-0 flex-1 focus:outline-hidden",
            // The menu's room is also scroll padding, so content scrolled
            // into view (focus, a rail that measures) stays above the menu.
            fullHeight ? "flex flex-col overflow-hidden" : "overflow-y-auto scroll-pb-(--menu-clearance)",
          )}
        >
          {sheeted ? (
            <div
              className={cx(
                "mx-auto w-full max-w-7xl px-2 pt-2 pb-(--menu-clearance) sm:px-4 sm:pt-3",
                fullHeight && "min-h-0 flex-1",
              )}
            >
              {/* page-sheet, not glass-sheet: no blur and no clip, so the
                 pages' fixed overlays stay on the viewport (index.css). */}
              <div className={cx("page-sheet rounded-panel", fullHeight && "h-full")}>
                <PageOutlet />
              </div>
            </div>
          ) : (
            <div className="pb-(--menu-clearance)">
              <PageOutlet />
            </div>
          )}
        </main>
      </div>

      {/* The fade at the bottom edge, under the menu and over the page; it is
         lower than --menu-clearance, so content scrolled fully into view
         above the menu is never under it. */}
      <div
        aria-hidden="true"
        data-scroll-fade=""
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-14 bg-linear-to-b from-transparent to-(--sky-ground)/85"
      />

      <GlassMenu />

      {/* First-time onboarding: shows when the user is logged in but has
         no mode set yet. Existing users were backfilled to "general" by
         a data migration so they don't see this on next login. */}
      {user && !user.mode && <OnboardingModal />}
    </>
  );
}
