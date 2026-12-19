import axios from "axios";
import { goTo } from "./navigate";

const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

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

client.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem("refresh_token");

      if (refreshToken) {
        let access;
        try {
          const response = await axios.post(`${API_BASE_URL}/users/token/refresh/`, {
            refresh: refreshToken,
          });
          access = response.data.access;
        } catch (refreshError) {
          if (!refreshRefused(refreshError)) return Promise.reject(refreshError);
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          signInAgain();
          return Promise.reject(error);
        }
        localStorage.setItem("access_token", access);
        originalRequest.headers.Authorization = `Bearer ${access}`;
        return client(originalRequest);
      }
    }

    return Promise.reject(error);
  }
);

export default client;
