import { createElement } from "react";

/** The one nav icon style: 20 px ink-blue pen-line icon, decorative (the label names the link). */
export function navIcon(Icon) {
  return createElement(Icon, { size: 20, className: "shrink-0 text-accent" });
}
