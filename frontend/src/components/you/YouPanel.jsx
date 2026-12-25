import { useId } from "react";
import { YOU_PANEL } from "./styles";

/*
 * One section of a You page (Progress, Report, the mistake journal) as a
 * glass panel on the sky: an h2 that names the section, an optional `note`
 * at its right (a margin note, "all time"), an optional quiet `description`
 * under it, then the section's content. `titleId` names the heading when the
 * page needs a stable id; otherwise one is made.
 */
export function YouPanel({ title, description, note, titleId, children }) {
  const madeId = useId();
  const id = titleId ?? madeId;
  return (
    <section aria-labelledby={id} className={YOU_PANEL}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="m-0 min-w-0 text-body font-semibold text-fg [overflow-wrap:anywhere]">
          {title}
        </h2>
        {note !== undefined && note !== null && <span className="max-w-full shrink-0 text-small text-fg-2">{note}</span>}
      </div>
      {description && <p className="m-0 mt-1 text-small text-fg-3">{description}</p>}
      {children !== undefined && children !== null && <div className="mt-3 min-w-0">{children}</div>}
    </section>
  );
}

export default YouPanel;
