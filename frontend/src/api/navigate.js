// A full page load, kept in its own module so tests can stand in for it.
export function goTo(url) {
  window.location.assign(url);
}
