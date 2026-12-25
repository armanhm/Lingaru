import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "./ui";
import { LearningLanguageFlag } from "./ui/LearningLanguageFlag";
import OnboardingModal from "./OnboardingModal";
import PageErrorBoundary from "./PageErrorBoundary";
import BarGlass from "./shell/BarGlass";
import GlassMenu from "./shell/GlassMenu";
import SideMenu from "./shell/SideMenu";
import DictionarySearch from "./shell/DictionarySearch";
import { FOCUS_SKIP_TARGET, ShellChromeProvider } from "./shell/surfaceContext";
import { useMenuGlass } from "../hooks/useMenuGlass";
import { useMenuPosition } from "../hooks/useMenuPosition";
import { useSideMenu } from "../hooks/useSideMenu";
import { useSendFlashcardAnswers } from "../hooks/useFlashcardOutbox";
import { PageState } from "./patterns";

// The routed page. Pages load on demand, so one quiet line stands in until
// the chunk arrives (PageState, on the sky); the shell around it stays put. A page that cannot load
// or render shows one sentence and Reload instead of a blank screen. Both
// sit outside the page's Surface, so on the sky: they use on-sky text (fg).
function PageOutlet() {
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary resetKey={pathname}>
      <Suspense
        fallback={<PageState kind="loading" className="py-16 text-center" />}
      >
        <Outlet />
      </Suspense>
    </PageErrorBoundary>
  );
}

/*
 * The app shell over the sky (SkyBackdrop, drawn behind everything): the
 * routed page, with the wordmark and the dictionary search floating over its
 * top and the glass menu floating over its bottom. Nothing here paints an
 * opaque fill, so the sky shows. Each page declares at its route where it
 * sits (shell/Surface.jsx): on the page sheet, which Surface draws, or on the
 * sky. Its `focus` and `fill` reach the shell here, before the browser
 * paints: focus puts the header, the menu and both edges aside and shrinks
 * the menu's room to the safe area (index.css, :root[data-chrome="focus"]);
 * fill gives the page the scroll area's full height, where it scrolls inside
 * its own region.
 *
 * The scroll area (main) runs from the top of the screen to the bottom, so
 * the page scrolls on behind the header and behind the menu. The header has
 * no row and no fill of its own, only two small glass pieces (the wordmark
 * with the language flag, and the search button), so no band can show at
 * the top whatever the sky. The page starts with the header's room
 * (--header-clearance) and ends with the menu's (--menu-clearance) as
 * padding, so nothing starts hidden and the last of it can scroll above the
 * menu. Both edges are softened by strips beside main, never around it (a
 * mask or filter on main would also catch the pages' fixed overlays): at
 * the bottom a fade in the sky's ground colour, at the top a blur alone
 * (scroll-blur-top), which has no colour to disagree with the sky.
 *
 * From the lg breakpoint the learner may put the menu at the top, in the
 * header row, or have the whole left side as the menu (Settings;
 * hooks/useMenuPosition.js, which sets data-menu on the root). The rooms
 * follow it in index.css: at the top the header's room grows to the bar, on
 * the left main keeps --menu-clearance-left free (the open panel's room or
 * the strip's, hooks/useSideMenu.js), and either way the bottom keeps only
 * the safe area. On the left the wordmark and the language stand in the
 * menu, so the header keeps only the search button. The bottom fade belongs to the bar at the bottom, so it goes too:
 * the end of a page has no menu to scroll above.
 */
const PLAIN_CHROME = { focus: false, fill: false };

export default function Layout() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const mainRef = useRef(null);
  const menuPosition = useMenuPosition();
  // Puts the Clear glass choice on the root, on every page.
  useMenuGlass();
  const onLeft = menuPosition === "left";
  // One dictionary search, opened by the round button and by the left menu.
  const [searching, setSearching] = useState(false);
  // Flashcard answers given without a connection go out from any page.
  useSendFlashcardAnswers();

  // What the page's Surface declared; a page that declares nothing gets the
  // whole chrome.
  const [{ focus, fill }, setChrome] = useState(PLAIN_CHROME);
  const onChrome = useCallback(
    (next) => setChrome((now) => (now.focus === next.focus && now.fill === next.fill ? now : next)),
    [],
  );

  const side = useSideMenu(onLeft, focus);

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
      {/* Clip, not hidden: a hidden box can still be scrolled by a script, so
         bringing a part of a page into view moved the whole shell and took the
         header off the screen, with no way to scroll it back. */}
      <div data-shell="" className="relative flex h-dvh flex-col overflow-clip">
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

        {/* On the left the menu comes first, as it is seen. */}
        {!focus && onLeft && <SideMenu {...side} onSearch={() => setSearching(true)} />}

        {!focus && (
          <header
            className={cx(
              "pointer-events-none absolute inset-x-0 top-0 [--bar-layer:30] flex items-center gap-2 px-3 pt-3 sm:px-5",
              onLeft ? "justify-end" : "justify-between",
            )}
          >
            {!onLeft && (
              <BarGlass glass="control" className="relative min-w-0">
                <div className="glass-control pointer-events-auto relative flex h-11 min-w-0 items-center pr-2">
                  <Link
                    to="/"
                    className="inline-flex h-11 items-center rounded-full px-3 text-h3 text-fg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Lingaru
                  </Link>
                  {user && <LearningLanguageFlag language={user.target_language} />}
                </div>
              </BarGlass>
            )}
            {/* At the top the menu is in the header row, so Tab reaches it
               between the wordmark and the search, as it is seen. */}
            {menuPosition === "top" && <GlassMenu position="top" />}
            <BarGlass glass="control" className="pointer-events-auto relative">
              <DictionarySearch open={searching} onOpenChange={setSearching} />
            </BarGlass>
          </header>
        )}

        {/* The soft top edge: content scrolling up behind the header blurs
           away. Blur alone, faded by a mask, so it has no colour of its own;
           absent where blur is missing or transparency is reduced (index.css).
           Not on a fill page, whose region starts below the header. Its
           height is in TodayRail's sticky gap, so a stuck rail clears it. */}
        {!focus && !fill && (
          <div
            aria-hidden="true"
            data-scroll-fade-top=""
            className="scroll-blur-top pointer-events-none absolute inset-x-0 top-0 z-25 h-[calc(var(--header-clearance)+0.5rem)]"
          />
        )}

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className={cx(
            "scroll-area min-h-0 flex-1 focus:outline-hidden",
            // The menu's room on the left (none unless the menu is there).
            "pl-(--menu-clearance-left)",
            // The header's and the menu's room are also scroll padding, so
            // content scrolled into view (focus, a rail that measures) stays
            // clear of both.
            fill ? "flex flex-col overflow-hidden" : "overflow-y-auto scroll-pb-(--menu-clearance)",
            !focus && !fill && "scroll-pt-(--header-clearance)",
          )}
        >
          {/* The header's room starts the page and the menu's room ends it.
             The page's Surface draws the sheet, if it has one, inside it. */}
          <div
            className={cx(
              !focus && "pt-(--header-clearance)",
              "pb-(--menu-clearance)",
              fill && "flex min-h-0 flex-1 flex-col",
            )}
          >
            <ShellChromeProvider onChrome={onChrome}>
              <PageOutlet />
            </ShellChromeProvider>
          </div>
        </main>
      </div>

      {/* The fade at the bottom edge, under the menu and over the page; it is
         lower than --menu-clearance, so content scrolled fully into view
         above the menu is never under it. */}
      {!focus && menuPosition === "bottom" && (
        <>
          <div
            aria-hidden="true"
            data-scroll-fade=""
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-14 bg-linear-to-b from-transparent to-(--sky-ground)/85"
          />
          {/* The shell's lower edge, where the bar hangs: `relative` alone, with no
             z-index, so the bar's limit can blend with the page (BarGlass). With very
             large text the bar is wider than a phone: clipped, or the page would move. */}
          <div className="relative overflow-x-clip">
            <GlassMenu position="bottom" />
          </div>
        </>
      )}

      {/* First-time onboarding: shows when the user is logged in but has
         no mode set yet. Existing users were backfilled to "general" by
         a data migration so they don't see this on next login. */}
      {user && !user.mode && <OnboardingModal />}
    </>
  );
}
