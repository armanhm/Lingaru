import { cx } from "../../ui";

// One card of the first page on its glass. `bright` is the session's own, a
// step whiter than the others, so the eye lands there first.
export function Card({ labelledBy, card, bright = false, className, children }) {
  return (
    <section
      aria-labelledby={labelledBy}
      data-card={card}
      className={cx(bright ? "glass-sheet" : "glass", "flex h-full min-w-0 flex-col rounded-panel p-5 sm:p-6", className)}
    >
      {children}
    </section>
  );
}

export default Card;
