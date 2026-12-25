/*
 * Whose access token it is: its `user_id` claim as text, or null when there is
 * none to read. Only read, never checked: the server does that. Never log it.
 */
export function tokenOwner(token) {
  try {
    const body = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const id = JSON.parse(atob(body))?.user_id;
    return id == null ? null : String(id);
  } catch {
    return null;
  }
}
