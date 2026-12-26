import axios from "axios";
import { tellNewBadges } from "../lib/newBadges";
import { tokenOwner } from "../lib/tokenOwner";
import { goTo } from "./navigate";

const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// How long a keepalive POST waits for its answer, as the usual draft save.
const KEEPALIVE_TIMEOUT_MS = 15000;

// A POST the browser finishes after the page is gone (a keepalive fetch with
// the learner's token), for a save sent as the page is hidden or closed. It
// answers as `client.post` does: { data }, or an error with `response.status`
// and `response.data`. No refresh on a 401: the page may be gone by then.
// Unanswered after KEEPALIVE_TIMEOUT_MS it is aborted and rejects, so a
// caller waiting on it (a later save, a pause) is not held on a bad line.
export async function postKeepalive(url, body) {
  const token = localStorage.getItem("access_token");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KEEPALIVE_TIMEOUT_MS);
  let response;
  let data;
  try {
    response = await fetch(`${API_BASE_URL}${url}`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    tellNewBadges(response.headers);
    // A success must be read whole (a `stored: false` must not be missed): a
    // body that fails or hangs past the timeout rejects. A refusal's body is
    // only its code.
    data = response.ok ? await response.json() : await response.json().catch(() => ({}));
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const error = new Error(`Request failed with status code ${response.status}`);
    error.response = { status: response.status, data };
    throw error;
  }
  return { data };
}

client.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// The refresh endpoint answers 400 or 401 when the refresh token is missing,
// expired or revoked: only then is the session over. Any other failure (no
// network, a 5xx) keeps the tokens and passes that failure on, so the caller
// sees an outage, not a sign-out.
function refreshRefused(err) {
  const status = err?.response?.status;
  return status === 400 || status === 401;
}

// Sends the learner to sign in with the page they were on as `next`, which
// Login reads back through lib/returnPath.js. Never from the sign-in page
// itself, so a failed refresh there cannot loop.
function signInAgain() {
  const { pathname, search, hash } = window.location;
  if (pathname.toLowerCase().startsWith("/login")) return;
  goTo(`/login?next=${encodeURIComponent(pathname + search + hash)}`);
}

// One refresh at a time: requests refused together wait for the same call.
// The backend rotates refresh tokens, so the answer's `refresh` replaces the
// stored one (without it an active learner would be signed out when the
// token from their last password sign-in expires), and parallel refreshes
// with the same token could refuse each other once rotation blacklists the
// old one. A refused refresh ends the session here, once.
//
// The stored tokens may change while the call runs (a logout, another
// learner signing in on this tab). The answer then belongs to a session that
// is gone: nothing is written or cleared, and the waiters fail with their
// 401 without a retry, since a request the previous learner started (an
// answer, a save) must never run as someone else. The same when the stored
// tokens were already another learner's before the call (signed in from
// another tab): the retry goes out only as the learner who sent the request.
let refreshInFlight = null;

class SessionChanged extends Error {}

function refreshSession(refreshToken) {
  if (!refreshInFlight) {
    const stillOurs = () => localStorage.getItem("refresh_token") === refreshToken;
    refreshInFlight = axios
      .post(`${API_BASE_URL}/users/token/refresh/`, { refresh: refreshToken })
      .then((response) => {
        if (!stillOurs()) throw new SessionChanged();
        const { access, refresh } = response.data;
        localStorage.setItem("access_token", access);
        if (refresh) localStorage.setItem("refresh_token", refresh);
        return access;
      })
      .catch((refreshError) => {
        if (refreshRefused(refreshError) && stillOurs()) {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          signInAgain();
        }
        throw refreshError;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

client.interceptors.response.use(
  (response) => {
    tellNewBadges(response.headers);
    return response;
  },
  async (error) => {
    tellNewBadges(error.response?.headers);
    const originalRequest = error.config;

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem("refresh_token");

      if (refreshToken) {
        let access;
        try {
          access = await refreshSession(refreshToken);
        } catch (refreshError) {
          // Refused, or the session changed meanwhile: report the original
          // 401. Anything else is an outage: report that, the tokens are kept.
          const ended = refreshRefused(refreshError) || refreshError instanceof SessionChanged;
          return Promise.reject(ended ? error : refreshError);
        }
        const sentBy = tokenOwner(String(originalRequest.headers.Authorization ?? "").replace("Bearer ", ""));
        const nowBy = tokenOwner(access);
        if (sentBy && nowBy && sentBy !== nowBy) return Promise.reject(error);
        originalRequest.headers.Authorization = `Bearer ${access}`;
        return client(originalRequest);
      }
    }

    return Promise.reject(error);
  }
);

export default client;
