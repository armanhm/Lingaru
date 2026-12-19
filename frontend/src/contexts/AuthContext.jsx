import { createContext, useContext, useState, useEffect, useCallback } from "react";
import client from "../api/client";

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

  const loadMe = useCallback(
    () =>
      client
        .get("/users/me/")
        .then((res) => {
          setUser(res.data);
          detectTimezone(res.data, (timezone) => setUser((u) => (u ? { ...u, timezone } : u)));
        })
        .catch((err) => {
          if (isAuthFailure(err)) {
            localStorage.removeItem("access_token");
            localStorage.removeItem("refresh_token");
          } else {
            setBootFailed(true);
          }
        })
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    if (localStorage.getItem("access_token")) loadMe();
  }, [loadMe]);

  const retryBoot = () => {
    setLoading(true);
    setBootFailed(false);
    return loadMe();
  };

  const login = async (username, password) => {
    const response = await client.post("/users/login/", { username, password });
    localStorage.setItem("access_token", response.data.access);
    localStorage.setItem("refresh_token", response.data.refresh);
    const userResponse = await client.get("/users/me/");
    setUser(userResponse.data);
    setBootFailed(false);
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
  // Device preferences in localStorage (theme, sky) stay.
  const logout = () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    try {
      sessionStorage.clear();
    } catch {
      // storage unavailable: nothing to clear
    }
    setUser(null);
    setBootFailed(false);
  };

  const refreshUser = () =>
    client.get("/users/me/").then((res) => setUser(res.data));

  return (
    <AuthContext.Provider value={{ user, loading, bootFailed, retryBoot, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
