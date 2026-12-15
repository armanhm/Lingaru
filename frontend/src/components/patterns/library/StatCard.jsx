import { Link } from "react-router-dom";
import { cx } from "../../ui";
import { LIBRARY_FOCUS } from "./styles";

/*
 * One number beside the continue card ("Due to review: 3 topics"), with an
 * optional action (`{ label, to }`) when the page has one.
 */
export function StatCard({ label, value, action }) {
  return (
    <div data-stat-card="" className="glass flex flex-col justify-between gap-2 rounded-panel px-5 py-5 sm:px-6">
      <dl className="m-0">
        <dt className="text-small text-fg-2">{label}</dt>
        <dd className="m-0 mt-1 text-h2 text-fg">{value}</dd>
      </dl>
      {action && (
        <Link
          to={action.to}
          className={cx(
            "inline-flex min-h-11 items-center self-start rounded-sm text-body font-semibold text-accent-strong underline-offset-4 hover:underline",
            LIBRARY_FOCUS,
          )}
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}

export default StatCard;
