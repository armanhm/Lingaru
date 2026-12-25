import { Link } from "react-router-dom";
import { cx } from "../ui";

const TILE =
  "glass rounded-lg flex w-full min-h-11 items-start gap-4 p-4 text-left " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover) " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

/**
 * One tile of a hub page: a glass panel with a drawn icon, a label and one
 * line. A link when given `to`, a button when given `onClick`. Its content
 * sits at the top, so in a grid of equal tiles (HubPage) the icons and the
 * labels line up across tiles, whatever the length of each line.
 */
export function HubTile({ to, onClick, icon: Icon, label, line, className }) {
  const body = (
    <>
      <span aria-hidden="true" className="glass-control flex size-11 shrink-0 items-center justify-center">
        <Icon size={22} className="text-accent" />
      </span>
      <span className="min-w-0">
        <span data-tile-label="" className="block text-body font-semibold text-fg">
          {label}
        </span>
        <span data-tile-line="" className="mt-0.5 block text-small text-fg-2">
          {line}
        </span>
      </span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className={cx(TILE, className)}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cx(TILE, "cursor-pointer", className)}>
      {body}
    </button>
  );
}
