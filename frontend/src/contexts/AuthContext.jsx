import { createContext, useContext, useState, useEffect } from "react";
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

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (token) {
      client
        .get("/users/me/")
        .then((res) => {
          setUser(res.data);
          detectTimezone(res.data, (timezone) => setUser((u) => (u ? { ...u, timezone } : u)));
        })
        .catch(() => {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (username, password) => {
    const response = await client.post("/users/login/", { username, password });
    localStorage.setItem("access_token", response.data.access);
    localStorage.setItem("refresh_token", response.data.refresh);
    const userResponse = await client.get("/users/me/");
    setUser(userResponse.data);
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

  const logout = () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    setUser(null);
  };

  const refreshUser = () =>
    client.get("/users/me/").then((res) => setUser(res.data));

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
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
