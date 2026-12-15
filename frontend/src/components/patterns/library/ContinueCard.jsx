import { useId } from "react";
import { Link } from "react-router-dom";
import { cx } from "../../ui";
import { Meter } from "./Meter";
import { LIBRARY_FOCUS, LIBRARY_HOVER } from "./styles";

/*
 * The one "continue" card of a library: it picks up where the learner
 * stopped. `label` says why ("Continue with"), then the title, one line and
 * an optional bar (`progress`, 0..1). The whole card is one link.
 */
export function ContinueCard({ label, title, line, progress, to }) {
  const id = useId();
  const ids = { label: `${id}-label`, title: `${id}-title`, line: `${id}-line` };
  return (
    <Link
      to={to}
      aria-labelledby={[ids.label, ids.title, line && ids.line].filter(Boolean).join(" ")}
      className={cx("glass block rounded-panel px-5 py-5 sm:px-6", LIBRARY_HOVER, LIBRARY_FOCUS)}
    >
      <span id={ids.label} className="block text-small text-fg-2">
        {label}
      </span>
      <span id={ids.title} className="mt-1 block text-h3 text-fg [overflow-wrap:anywhere]">
        {title}
      </span>
      {line && (
        <span id={ids.line} className="mt-1 block text-small text-fg-2">
          {line}
        </span>
      )}
      {progress !== undefined && <Meter value={progress} labelledBy={ids.title} />}
    </Link>
  );
}

export default ContinueCard;
