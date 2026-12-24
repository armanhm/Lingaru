import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * Keeps a running test from being left by accident.
 *
 * While `active`, a reload or a closed tab asks first (not while `paused`:
 * nothing can be lost then), and the browser's Back calls `onBack` (the page
 * opens its quit confirmation) instead of leaving: a history entry of our own
 * (same address) sits in front of the page. Back uses it up; it is put back
 * once `confirmOpen` is false again (the learner kept going). A reload on that
 * entry finds it already there. Once `done`, the entry goes, so Back leaves at
 * once.
 */
export function useLeaveGuard({ active, paused, done, confirmOpen, onBack }) {
  // The guard's history entry: null before the first, false once Back has
  // used it, true while it is in place.
  const guardRef = useRef(null);
  const live = useRef({ paused, onBack });
  useLayoutEffect(() => {
    live.current = { paused, onBack };
  });

  useEffect(() => {
    if (!active) return undefined;
    const onBeforeUnload = (e) => {
      if (live.current.paused) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onPop = () => {
      guardRef.current = false;
      live.current.onBack();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPop);
    };
  }, [active]);

  useEffect(() => {
    if (!active || confirmOpen || guardRef.current) return;
    if (guardRef.current === null && window.history.state?.examGuard) {
      guardRef.current = true;
      return;
    }
    window.history.pushState({ ...window.history.state, examGuard: true }, "");
    guardRef.current = true;
  }, [active, confirmOpen]);

  useEffect(() => {
    if (!done || !guardRef.current) return;
    guardRef.current = false;
    if (window.history.state?.examGuard) window.history.back();
  }, [done]);
}
