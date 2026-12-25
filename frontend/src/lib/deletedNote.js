/*
 * "The account was just deleted here", for the sign-in page. It outlives a full
 * page load, which api/client.js does when a session is refused: what the app
 * holds in memory is lost there. It names nobody.
 */
const KEY = "lingaru:account-deleted";

const calmly = (work) => {
  try {
    return work();
  } catch {
    return undefined; // storage unavailable: the page only knows until it is loaded anew
  }
};

export const leaveDeletedNote = () => calmly(() => sessionStorage.setItem(KEY, "1"));
export const hasDeletedNote = () => calmly(() => sessionStorage.getItem(KEY)) === "1";
export const dropDeletedNote = () => calmly(() => sessionStorage.removeItem(KEY));
