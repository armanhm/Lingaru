import { useId } from "react";
import { Link } from "react-router-dom";
import { GLASS_FOCUS, cx } from "../../ui";
import { Meter } from "./Meter";
import { LIBRARY_HOVER } from "./styles";

/*
 * One glass tile of a library: the title, one line of status and, when the
 * library has the learner's results, a thin bar (`progress`, 0..1). A
 * library with no progress data passes no `progress` and draws no bar. The
 * whole tile is one link, named by its title and status. `lang` (optional)
 * is the title's language when it is not the interface's ("fr" for a French
 * title in the English UI), and a long word of the title breaks with a
 * hyphen in that language; without it the tile is exactly as before.
 */
export function Tile({ title, status, progress, to, lang }) {
  const id = useId();
  const titleId = `${id}-title`;
  const statusId = `${id}-status`;
  return (
    <Link
      to={to}
      aria-labelledby={status ? `${titleId} ${statusId}` : titleId}
      className={cx(
        "glass flex h-full min-h-28 flex-col justify-between gap-3 rounded-lg p-4 text-left",
        LIBRARY_HOVER,
        GLASS_FOCUS,
      )}
    >
      <span
        id={titleId}
        lang={lang}
        className={cx("block text-body font-semibold text-fg [overflow-wrap:anywhere]", lang && "hyphens-auto")}
      >
        {title}
      </span>
      <span className="block">
        {status && (
          <span id={statusId} className="block text-small text-fg-2">
            {status}
          </span>
        )}
        {progress !== undefined && <Meter value={progress} labelledBy={titleId} />}
      </span>
    </Link>
  );
}

export default Tile;
