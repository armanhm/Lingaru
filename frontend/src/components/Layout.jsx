import { Suspense, useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  HomeIcon, TodayIcon, ReportIcon, NotesIcon, TopicsIcon, DiscoverIcon, NewsIcon, AssistantIcon, AgentsIcon,
  DictionaryIcon, OurNotesIcon, ProgressIcon, DictationIcon, PronunciationIcon,
  ConjugationIcon, FlashcardsIcon, GamesIcon, GrammarIcon, ExamIcon, MenuIcon, CloseIcon,
  ChevronDownIcon, SettingsIcon, LogOutIcon, SidebarCollapseIcon, SidebarExpandIcon,
} from "./icons";
import { useAuth } from "../contexts/AuthContext";
import { useSky } from "../contexts/SkyContext";
import { filterNavForMode } from "../lib/modeConfig";
import { isTcfLearner } from "../lib/tcf";
import { navIcon } from "../lib/navIcon";
import { Badge, IconButton, cx } from "./ui";
import { SCRIM } from "./ui/overlay";
import { LearningLanguageFlag } from "./ui/LearningLanguageFlag";
import OnboardingModal from "./OnboardingModal";
import PageErrorBoundary from "./PageErrorBoundary";

const NAV_SECTIONS = [
  {
    label: null,
    items: [
      { to: "/today", labelKey: "nav.today", languages: ["fr"], icon: navIcon(TodayIcon) },
      { to: "/report", labelKey: "nav.report", languages: ["fr"], tcf: true, icon: navIcon(ReportIcon) },
      { to: "/", labelKey: "nav.dashboard", icon: navIcon(HomeIcon) },
      { to: "/my-notes", labelKey: "nav.myNotes", icon: navIcon(NotesIcon) },
      { to: "/topics", labelKey: "nav.topics", icon: navIcon(TopicsIcon) },
      { to: "/discover", labelKey: "nav.discover", icon: navIcon(DiscoverIcon) },
      { to: "/news", labelKey: "nav.news", icon: navIcon(NewsIcon) },
      { to: "/assistant", labelKey: "nav.assistant", icon: navIcon(AssistantIcon) },
      { to: "/agents", labelKey: "nav.agents", icon: navIcon(AgentsIcon) },
    ],
  },
  {
    label: null,
    items: [
      { to: "/dictionary", labelKey: "nav.dictionary", icon: navIcon(DictionaryIcon) },
      { to: "/our-notes", labelKey: "nav.ourNotes", languages: ["en"], icon: navIcon(OurNotesIcon) },
      { to: "/progress", labelKey: "nav.progress", icon: navIcon(ProgressIcon) },
    ],
  },
  {
    labelKey: "nav.practice",
    collapsible: true,
    items: [
      { to: "/practice/dictation", labelKey: "nav.dictation", icon: navIcon(DictationIcon) },
      { to: "/practice/pronunciation", labelKey: "nav.pronunciation", icon: navIcon(PronunciationIcon) },
      { to: "/practice/conjugation", labelKey: "nav.conjugation", icon: navIcon(ConjugationIcon) },
      { to: "/practice/srs", labelKey: "nav.flashcards", icon: navIcon(FlashcardsIcon) },
      { to: "/mini-games", labelKey: "nav.miniGames", icon: navIcon(GamesIcon) },
      { to: "/grammar", labelKey: "nav.grammarBooster", icon: navIcon(GrammarIcon) },
      { to: "/exam-prep", labelKey: "nav.examPrep", icon: navIcon(ExamIcon) },
    ],
  },
];

// Keyboard focus ring for items inside scroll containers: inset so it is not clipped.
const INSET_RING =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

// ── UserMenu ─────────────────────────────────────────────────────────────────
function UserMenu({ user, collapsed, onLogout, onNavigate }) {
  const { dark, setTheme } = useSky();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (!user) return null;

  const rowClass =
    "flex items-center gap-3 w-full px-4 min-h-11 text-small text-fg-2 hover:bg-canvas hover:text-fg " +
    "transition-colors duration-150 ease-out " + INSET_RING;

  return (
    <div
      ref={ref}
      className="border-t border-line p-3 relative"
      onKeyDown={(e) => {
        // One Escape closes only the innermost open thing: here, the dropdown.
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx(
          "flex items-center gap-2 w-full px-2 min-h-11 rounded-xl text-fg-2 hover:bg-card hover:text-fg",
          "transition-colors duration-150 ease-out",
          INSET_RING,
          collapsed && "justify-center",
        )}
        title={collapsed ? user.username : undefined}
      >
        <span
          aria-hidden="true"
          className="w-7 h-7 bg-accent text-on-accent rounded-full flex items-center justify-center text-caption font-semibold shrink-0"
        >
          {user.username?.[0]?.toUpperCase() || "U"}
        </span>
        {collapsed ? (
          <span className="sr-only">{user.username}</span>
        ) : (
          <>
            <span className="text-small font-medium truncate flex-1 text-left">{user.username}</span>
            <ChevronDownIcon
              mono
              size={16}
              className={cx("text-fg-3 shrink-0", !open && "rotate-180")}
            />
          </>
        )}
      </button>

      {open && (
        <div
          className={cx(
            "absolute bottom-full mb-2 bg-card rounded-xl border border-line shadow-card-elevated overflow-hidden z-50",
            collapsed ? "left-14 w-52" : "left-3 right-3",
          )}
        >
          <div className="flex items-center justify-between gap-3 px-4 min-h-11">
            <span className="text-small text-fg-2">
              {dark ? t("settings.appearance.darkMode") : t("settings.appearance.lightMode")}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              aria-label={t("settings.appearance.darkMode")}
              onClick={() => setTheme(dark ? "day" : "night")}
              className={cx(
                "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border",
                "after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']",
                "transition-colors duration-150 ease-out motion-reduce:transition-none",
                "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                dark ? "bg-accent border-transparent" : "bg-canvas border-line-strong",
              )}
            >
              <span
                aria-hidden="true"
                className={cx("block size-5 rounded-full transition-transform duration-150 motion-reduce:transition-none", dark ? "translate-x-[23px] bg-on-accent" : "translate-x-[3px] bg-fg-3")}
              />
            </button>
          </div>

          <div className="h-px bg-line" />

          <Link
            to="/settings"
            onClick={() => {
              setOpen(false);
              onNavigate?.();
            }}
            className={rowClass}
          >
            <SettingsIcon mono size={16} className="text-fg-3 shrink-0" />
            {t("nav.settings")}
          </Link>

          <div className="h-px bg-line" />

          <button
            type="button"
            onClick={() => { setOpen(false); onLogout(); }}
            className={cx(rowClass, "text-err hover:text-err hover:bg-err-bg")}
          >
            <LogOutIcon mono size={16} className="shrink-0" />
            {t("auth.logout")}
          </button>
        </div>
      )}
    </div>
  );
}

// ── MobilePanel ──────────────────────────────────────────────────────────────
// Phone menu. It is a modal dialog: Layout makes the rest of the app `inert`
// while it is open; here focus moves in, Tab stays inside, Escape or the
// backdrop closes it, body scroll is locked, and focus returns to the opener
// (or via `focusFallback` when `restoreFocusRef` says the opener is gone).
function MobilePanel({ label, closeLabel, onClose, restoreFocusRef, focusFallback, children }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    const opener = document.activeElement;
    const panel = panelRef.current;
    panel?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const focusable = Array.from(panel.querySelectorAll("a[href], button:not([disabled])"));
      if (focusable.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inList = focusable.includes(active);
      if (e.shiftKey && (!inList || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inList || active === last)) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = true;
      if (!restore) focusFallback();
      else if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [restoreFocusRef, focusFallback]);

  return (
    <div className="md:hidden fixed inset-0 z-50">
      <div aria-hidden="true" className={cx("absolute inset-0", SCRIM)} onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-canvas border-r border-line p-3 flex flex-col focus:outline-hidden"
      >
        <div className="flex items-center justify-between pb-2">
          <span className="text-h3 text-fg px-6">Lingaru</span>
          <IconButton size="sm" label={closeLabel} icon={<CloseIcon mono size={20} />} onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

// ── Layout ────────────────────────────────────────────────────────────────────
const COLLAPSED_SECTIONS_KEY = "lingaru.sidebar.collapsedSections.v1";

function loadCollapsedSections() {
  try {
    const raw = localStorage.getItem(COLLAPSED_SECTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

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

export default function Layout() {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef(null);
  const restoreFocusRef = useRef(true);
  const mobileOpenRef = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState(loadCollapsedSections);

  // Filter the nav by the user's mode. New signups (mode === null) get the
  // general nav until they finish onboarding, keeps the layout stable
  // while the modal is up.
  const tcfLearner = isTcfLearner(user);
  const navSections = useMemo(() => {
    const sections = filterNavForMode(NAV_SECTIONS, user?.mode || "general", user?.target_language);
    return sections
      .map((section) => ({ ...section, items: section.items.filter((it) => !it.tcf || tcfLearner) }))
      .filter((section) => section.items.length > 0);
  }, [user?.mode, user?.target_language, tcfLearner]);

  const toggleSection = (label) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [label]: !prev[label] };
      try { localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify(next)); }
      catch { /* ignore */ }
      return next;
    });
  };

  const isActive = (path) => {
    const [base, query] = path.split("?");
    if (base === "/") return location.pathname === "/";
    // Items with a query param need exact path + param match
    if (query) {
      const [paramKey, paramVal] = query.split("=");
      return location.pathname === base && new URLSearchParams(location.search).get(paramKey) === paramVal;
    }
    // Exact match only, prevents /progress from lighting up when on /progress/mistakes
    return location.pathname === base;
  };

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // The phone menu only exists below the md breakpoint (48rem, as in the CSS):
  // close it when the viewport reaches desktop width, and do not hand focus
  // back to the menu button, which is hidden there.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia("(min-width: 48rem)");
    const onChange = (e) => {
      if (!e.matches) return;
      // Only an open menu loses its opener; a closed one has nothing to restore.
      if (mobileOpenRef.current) restoreFocusRef.current = false;
      setMobileOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    mobileOpenRef.current = mobileOpen;
    if (mobileOpen) restoreFocusRef.current = true;
  }, [mobileOpen]);

  const focusMain = useCallback(() => mainRef.current?.focus(), []);

  const skipToContent = (e) => {
    e.preventDefault();
    mainRef.current?.focus();
  };

  const modeChip = user?.mode && (
    <Badge tone="neutral">{t(`modes.${user.mode}.shortLabel`)}</Badge>
  );

  // Called as a function (not mounted as a component) so its DOM, and the
  // focus inside it, survives re-renders.
  const renderSidebar = ({ onNav }) => {
    const compact = !onNav && collapsed; // icon-only rail (desktop only)
    return (
      <div className="flex flex-col h-full">
        {onNav ? (
          // The drawer supplies the wordmark as its title.
          <div className="flex items-center gap-2 px-6 pb-3 border-b border-line">
            {user && <LearningLanguageFlag language={user.target_language} />}
            {modeChip}
          </div>
        ) : (
          <div className={cx("flex items-center gap-2 py-3 border-b border-line", compact ? "justify-center px-2" : "px-6")}>
            {!compact && (
              <div className="flex flex-col items-start gap-1 min-w-0">
                <div className="flex items-center">
                  <Link
                    to="/"
                    className={cx("text-h3 text-fg rounded-lg min-h-11 inline-flex items-center", INSET_RING)}
                  >
                    Lingaru
                  </Link>
                  {user && <LearningLanguageFlag language={user.target_language} />}
                </div>
                {modeChip}
              </div>
            )}
            <IconButton
              size="sm"
              className={cx("-my-1", !compact && "ml-auto")}
              label={compact ? t("layout.expandSidebar") : t("layout.collapseSidebar")}
              aria-expanded={!compact}
              icon={compact ? <SidebarExpandIcon mono size={20} /> : <SidebarCollapseIcon mono size={20} />}
              onClick={() => setCollapsed(!compact)}
            />
          </div>
        )}

        <nav aria-label={t("layout.mainNav")} className="flex-1 overflow-y-auto py-4 space-y-4 px-3">
          {navSections.map((section) => {
            const hasActive = section.items.some((it) => isActive(it.to));
            // A section is hidden only if collapsible AND user collapsed it AND
            // no active item lives inside it (so the user can still see where they are).
            const sectionLabel = section.labelKey ? t(section.labelKey) : null;
            const userCollapsed = !!collapsedSections[section.labelKey];
            const sectionOpen = !section.collapsible || !userCollapsed || hasActive;

            return (
              <div key={section.labelKey ?? "main"}>
                {sectionLabel && !compact && (
                  section.collapsible ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.labelKey)}
                      className={cx(
                        "w-full flex items-center gap-1.5 px-3 min-h-11 md:min-h-10 rounded-xl group",
                        "text-eyebrow uppercase text-fg-3 hover:text-fg-2 transition-colors duration-150 ease-out",
                        INSET_RING,
                      )}
                      aria-expanded={sectionOpen}
                    >
                      <span className="flex-1 text-left">{sectionLabel}</span>
                      <ChevronDownIcon
                        mono
                        size={14}
                        className={cx("shrink-0", sectionOpen && "rotate-180")}
                      />
                    </button>
                  ) : (
                    <p className="px-3 mb-1.5 text-eyebrow uppercase text-fg-3">{sectionLabel}</p>
                  )
                )}

                {sectionOpen && (
                  <div className="space-y-0.5">
                    {section.items.map((item) => {
                      const active = isActive(item.to);
                      const itemLabel = item.labelKey ? t(item.labelKey) : item.label;
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={onNav}
                          title={compact ? itemLabel : undefined}
                          aria-label={compact ? itemLabel : undefined}
                          aria-current={active ? "page" : undefined}
                          className={cx(
                            "relative flex items-center gap-3 px-3 min-h-11 md:min-h-10 rounded-xl text-small",
                            "transition-colors duration-150 ease-out",
                            INSET_RING,
                            active
                              ? "text-fg font-medium"
                              : "text-fg-2 hover:bg-card hover:text-fg",
                            compact && "justify-center",
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 inset-y-2 w-0.5 rounded-full bg-accent"
                            />
                          )}
                          {item.icon}
                          {!compact && <span>{itemLabel}</span>}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <UserMenu user={user} collapsed={compact} onLogout={handleLogout} onNavigate={onNav} />
      </div>
    );
  };

  return (
    <>
    <div inert={mobileOpen} className="flex h-screen bg-canvas overflow-hidden">
      <a
        href="#main-content"
        onClick={skipToContent}
        className={cx(
          "sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60]",
          "focus:rounded-xl focus:border focus:border-line focus:bg-card focus:px-4 focus:py-2",
          "focus:text-small focus:font-medium focus:text-fg",
          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
        )}
      >
        {t("layout.skipToContent")}
      </a>

      {/* Desktop sidebar */}
      <aside className={cx("hidden md:flex flex-col bg-canvas border-r border-line shrink-0", collapsed ? "w-16" : "w-60")}>
        {renderSidebar({ onNav: null })}
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="md:hidden flex items-center gap-2 px-3 py-2 bg-canvas border-b border-line shrink-0">
          <IconButton label={t("layout.openMenu")} icon={<MenuIcon mono size={20} />} onClick={() => setMobileOpen(true)} />
          <Link
            to="/"
            className="text-h3 text-fg rounded-lg min-h-11 inline-flex items-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            Lingaru
          </Link>
        </header>

        {/* The Assistant page renders edge-to-edge with its own scrolling
           region so its sticky header and composer can span the full width. */}
        {location.pathname === "/assistant" ? (
          <main id="main-content" ref={mainRef} tabIndex={-1} className="flex-1 overflow-hidden focus:outline-hidden">
            <PageOutlet />
          </main>
        ) : (
          <main id="main-content" ref={mainRef} tabIndex={-1} className="flex-1 overflow-y-auto focus:outline-hidden">
            {/* Pages choose the centred column or the sheet in the route
               table (App.jsx, ColumnPage). */}
            <PageOutlet />
          </main>
        )}
      </div>

    </div>

    {/* Phone menu: a sibling of the app content, so that content can be inert. */}
    {mobileOpen && (
      <MobilePanel
        label={t("layout.menu")}
        closeLabel={t("common.close")}
        onClose={() => setMobileOpen(false)}
        restoreFocusRef={restoreFocusRef}
        focusFallback={focusMain}
      >
        {renderSidebar({ onNav: () => setMobileOpen(false) })}
      </MobilePanel>
    )}

    {/* First-time onboarding: shows when the user is logged in but has
       no mode set yet. Existing users were backfilled to "general" by
       a data migration so they don't see this on next login. */}
    {user && !user.mode && <OnboardingModal />}
    </>
  );
}
