import client from "./client";

/** Everything of the learner as a ZIP. `onBytes` hears how much has arrived: the size is not known before. */
export const downloadMyData = (lang, onBytes) =>
  client.get("/users/me/export/", {
    params: { lang },
    responseType: "blob",
    onDownloadProgress: (event) => onBytes?.(event.loaded),
  });

/** Deletes the account for good. `confirmation` is { password }, or { username } for an account without one. */
export const deleteMyAccount = (confirmation) => client.post("/users/me/delete/", confirmation);
