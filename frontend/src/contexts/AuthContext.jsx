import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import client from "../api/client";
import { clearMenuAttribute } from "../lib/menuPosition";
import { dropDeletedNote, leaveDeletedNote } from "../lib/deletedNote";
import { forgetLearner } from "../lib/forgetLearner";
import { forgetShown } from "../lib/lastShown";
import { dropDrafts } from "../lib/sessionDrafts";
import { dropAllUnsent, sweepUnsent } from "../lib/unsentChat";

const AuthContext = createContext(null);

const TZ_FLAG = "lingaru-tz-detected";

function markDetected() {
  try {
    localStorage.setItem(TZ_FLAG, "1");
  } catch {
    // storage unavailable: detection may run again, which is harmless
  }
}

// Once per browser, a learner still on the default zone gets the browser's
// zone. The flag keeps a zone chosen by hand from ever being overridden; it
// is set only once the zone is saved (or already right), so a failed save is
// tried again on the next visit. Silent on any failure.
function detectTimezone(me, onSaved) {
  try {
    if (!me || me.timezone !== "Europe/Paris" || localStorage.getItem(TZ_FLAG)) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    if (zone === me.timezone) {
      markDetected();
      return;
    }
    client
      .patch("/users/me/", { timezone: zone })
      .then(() => {
        markDetected();
        onSaved(zone);
      })
      .catch(() => {});
  } catch {
    // storage or Intl unavailable: skip
  }
}

const SESSION_OWNER = "lingaru:session-owner";

// sessionStorage holds per-learner state (exam and grammar session payloads,
// the resume link). It records whose it is: when a different learner signs in
// on the same tab it is cleared first, while the same learner signing back in
// after an expiry keeps it. Silent when storage is unavailable.
// Trade-off: storage with no owner yet (a tab from before this record
// existed) is kept and claimed by whoever signs in first. That spares a
// learner's exam in progress across the change, at the cost of one window
// where another learner on the same tab could inherit it.
function claimSessionStorage(me) {
  // Someone is signed in: a deletion on this tab before is no longer news.
  dropDeletedNote();
  if (me?.id == null) return;
  try {
    const owner = sessionStorage.getItem(SESSION_OWNER);
    if (owner !== null && owner !== String(me.id)) sessionStorage.clear();
    sessionStorage.setItem(SESSION_OWNER, String(me.id));
  } catch {
    // storage unavailable: nothing to claim
  }
}

// Only the server refusing the session ends it. The client already tried a
// refresh on 401, so a 401 (or 403) here means the tokens are no longer good.
// Anything else (no network, a 5xx) keeps the tokens so a retry can succeed.
function isAuthFailure(err) {
  const status = err?.response?.status;
  return status === 401 || status === 403;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem("access_token")));
  const [bootFailed, setBootFailed] = useState(false);

  // The account was just deleted here: Login says so, until someone signs in.
  const [deleted, setDeleted] = useState(false);

  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const retryingRef = useRef(false);

  // `again`: another tab may sign someone in while this call is on its way, and
  // then the refusal is about tokens that are gone. The new ones stay, and the
  // learner they belong to is loaded instead, once.
  const loadMe = useCallback(() => {
    const load = (again) => {
      const askedWith = localStorage.getItem("refresh_token");
      return client
        .get("/users/me/")
        .then((res) => {
          claimSessionStorage(res.data);
          setUser(res.data);
          setBootFailed(false);
          detectTimezone(res.data, (timezone) => setUser((u) => (u ? { ...u, timezone } : u)));
          return "ok";
        })
        .catch((err) => {
          // The first-paint script may have set the menu's place from the
          // device's copy; with no session, the page has no menu.
          clearMenuAttribute();
          if (isAuthFailure(err)) {
            const stored = localStorage.getItem("refresh_token");
            const replaced = stored !== null && stored !== askedWith;
            if (replaced && again) return load(false);
            if (!replaced) {
              localStorage.removeItem("access_token");
              localStorage.removeItem("refresh_token");
            }
            setBootFailed(false);
            return "refused";
          }
          setBootFailed(true);
          return "failed";
        });
    };
    return load(true).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    sweepUnsent();
    if (localStorage.getItem("access_token")) loadMe();
  }, [loadMe]);

  // Tries the boot call again after a failure. The notice stays on screen
  // meanwhile (`retrying`), so focus is not lost; a second call while one is
  // running is ignored. `retryFailed` drives the notice's polite live line,
  // the only signal a screen reader gets that the retry did not work; it is
  // cleared when the next retry starts.
  const retryBoot = useCallback(() => {
    if (retryingRef.current) return Promise.resolve();
    retryingRef.current = true;
    setRetrying(true);
    setRetryFailed(false);
    return loadMe()
      .then((outcome) => setRetryFailed(outcome === "failed"))
      .finally(() => {
        retryingRef.current = false;
        setRetrying(false);
      });
  }, [loadMe]);

  // While the server is out of reach, try again as soon as the device is
  // back online.
  useEffect(() => {
    if (!bootFailed) return undefined;
    const onOnline = () => retryBoot();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [bootFailed, retryBoot]);

  const login = async (username, password) => {
    const response = await client.post("/users/login/", { username, password });
    localStorage.setItem("access_token", response.data.access);
    localStorage.setItem("refresh_token", response.data.refresh);
    const userResponse = await client.get("/users/me/");
    claimSessionStorage(userResponse.data);
    setUser(userResponse.data);
    setBootFailed(false);
    setDeleted(false);
    return userResponse.data;
  };

  const register = async (username, email, password, passwordConfirm) => {
    // New accounts are created inactive, an admin must approve them
    // before they can log in. We DO NOT call login() here.
    const res = await client.post("/users/register/", {
      username,
      email,
      password,
      password_confirm: passwordConfirm,
    });
    // Returns { status: "pending_approval", detail, username, email }
    return res.data;
  };

  // Everything in sessionStorage belongs to the learner on this tab (exam
  // and grammar session payloads, the resume link), so all of it goes.
  // Device preferences in localStorage (theme, sky) stay. Texts of today's
  // session not sent yet are in memory only, and go too, as do the chat
  // messages kept until they are answered.
  const logout = () => {
    clearMenuAttribute();
    dropDrafts();
    dropAllUnsent();
    forgetShown();
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    try {
      sessionStorage.clear();
    } catch {
      // storage unavailable: nothing to clear
    }
    setUser(null);
    setBootFailed(false);
    setRetryFailed(false);
  };

  // After the server has deleted the account: signs out and leaves nothing of
  // the learner on this device. The note is for a sign-in page that is loaded
  // anew; logout() empties the storage, so it comes after.
  const accountDeleted = () => {
    if (user) forgetLearner(user);
    setDeleted(true);
    logout();
    leaveDeletedNote();
  };

  const refreshUser = () =>
    client.get("/users/me/").then((res) => setUser(res.data));

  return (
    <AuthContext.Provider value={{ user, loading, bootFailed, retrying, retryFailed, retryBoot, login, register, logout, deleted, accountDeleted, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook lives beside its provider; an edit here only reloads the page in dev
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
