// After a deploy, an open tab asks for page chunks that no longer exist and
// Vite fires `vite:preloadError`. Reload once to fetch the new build. The time
// of that reload is kept in sessionStorage: a second failure soon after does
// not reload again (no loop), and the page's error boundary shows instead.
// Without sessionStorage nothing is reloaded.

export const PRELOAD_RELOAD_KEY = "lingaru.preload-reload-at";
const QUIET_MS = 60_000;

export function installPreloadRecovery(win = window) {
  const onError = (event) => {
    try {
      const last = Number(win.sessionStorage.getItem(PRELOAD_RELOAD_KEY) || 0);
      const now = Date.now();
      if (now - last < QUIET_MS) return;
      win.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now));
    } catch {
      return;
    }
    event.preventDefault();
    win.location.reload();
  };
  win.addEventListener("vite:preloadError", onError);
  return () => win.removeEventListener("vite:preloadError", onError);
}
