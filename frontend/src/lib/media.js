// Where the API's media files (audio clips) are served from.
export const API_BASE = import.meta.env?.VITE_API_URL || "/api";

// An audio_url may be absolute or relative to the site that serves the API
// (without its /api). Empty is null.
export function resolveMediaUrl(raw, apiBase = API_BASE) {
  if (!raw) return null;
  return raw.startsWith("http") ? raw : `${apiBase.replace(/\/api$/, "")}${raw}`;
}
