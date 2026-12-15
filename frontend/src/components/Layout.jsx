import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "./ui";
import { LearningLanguageFlag } from "./ui/LearningLanguageFlag";
import OnboardingModal from "./OnboardingModal";
import PageErrorBoundary from "./PageErrorBoundary";
import GlassMenu from "./shell/GlassMenu";
import DictionarySearch from "./shell/DictionarySearch";
import { FOCUS_SKIP_TARGET, ShellChromeProvider } from "./shell/surfaceContext";

// The routed page. Pages load on demand, so one quiet line stands in until
// the chunk arrives; the shell around it stays put. A page that cannot load
// or render shows one sentence and Reload instead of a blank screen. Both
// sit outside the page's Surface, so on the sky: they use on-sky text (fg).
function PageOutlet() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary resetKey={pathname}>
      <Suspense
        fallback={
          <p role="status" className="py-16 text-center text-small text-fg">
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
 * Each page declares at its route where it sits (shell/Surface.jsx): on the
 * page sheet, which Surface draws, or on the sky. Its `focus` and `fill`
 * reach the shell here, before the browser paints: focus puts the header,
 * the menu and both fades aside and shrinks the menu's room to the safe area
 * (index.css, :root[data-chrome="focus"]); fill gives the page the scroll
 * area's full height, where it scrolls inside its own region. The scroll
 * area reaches the bottom of the screen, so the page scrolls on behind the
 * glass menu; its content ends with --menu-clearance of padding, so the last
 * of it can scroll above the menu. A soft fade, drawn in the sky's ground
 * colour by a fixed strip that is no ancestor of the page (a mask on main
 * would also mask the pages' fixed overlays), softens the bottom edge. The
 * top edge, where content scrolls up under the header, gets the same kind of
 * strip in the sky's colour there (scroll-fade-top), hung from the bottom of
 * the header: beside main, never around it.
 */
const PLAIN_CHROME = { focus: false, fill: false };

export default function Layout() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const mainRef = useRef(null);

  // What the page's Surface declared; a page that declares nothing gets the
  // whole chrome.
  const [{ focus, fill }, setChrome] = useState(PLAIN_CHROME);
  const onChrome = useCallback(
    (next) => setChrome((now) => (now.focus === next.focus && now.fill === next.fill ? now : next)),
    [],
  );

  // On the root, so every bottom bar and toast (some outside the Layout)
  // reads the smaller clearance while the menu is away.
  useLayoutEffect(() => {
    if (!focus) return undefined;
    const root = document.documentElement;
    root.dataset.chrome = "focus";
    return () => {
      delete root.dataset.chrome;
    };
  }, [focus]);

  // In focus the skip link leads to the exercise card, if the page has one
  // (it lies inside main, so the link's address stays true either way).
  const skipToContent = (e) => {
    e.preventDefault();
    const card = focus ? document.getElementById(FOCUS_SKIP_TARGET) : null;
    (card ?? mainRef.current)?.focus();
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

        {!focus && (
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
        )}

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className={cx(
            "min-h-0 flex-1 focus:outline-hidden",
            // The menu's room is also scroll padding, so content scrolled
            // into view (focus, a rail that measures) stays above the menu.
            fill ? "flex flex-col overflow-hidden" : "overflow-y-auto scroll-pb-(--menu-clearance)",
          )}
        >
          {/* The menu's room ends the page. The page's Surface draws the
             sheet, if it has one, inside it. */}
          <div className={cx("pb-(--menu-clearance)", fill && "flex min-h-0 flex-1 flex-col")}>
            <ShellChromeProvider onChrome={onChrome}>
              <PageOutlet />
            </ShellChromeProvider>
          </div>
        </main>
      </div>

      {/* The fade at the bottom edge, under the menu and over the page; it is
         lower than --menu-clearance, so content scrolled fully into view
         above the menu is never under it. */}
      {!focus && (
        <>
          <div
            aria-hidden="true"
            data-scroll-fade=""
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-14 bg-linear-to-b from-transparent to-(--sky-ground)/85"
          />
          <GlassMenu />
        </>
      )}

      {/* First-time onboarding: shows when the user is logged in but has
         no mode set yet. Existing users were backfilled to "general" by
         a data migration so they don't see this on next login. */}
      {user && !user.mode && <OnboardingModal />}
    </>
  );
}
