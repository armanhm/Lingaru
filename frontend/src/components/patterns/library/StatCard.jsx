import { Link } from "react-router-dom";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * One number beside the continue card ("Due to review: 3 topics"), with an
 * optional quiet `detail` under it ("Your longest: 9") and an optional action
 * (`{ label, to }`) when the page has one.
 */
export function StatCard({ label, value, detail, action }) {
  return (
    <div className="glass flex flex-col justify-between gap-2 rounded-panel px-5 py-5 sm:px-6">
      <dl className="m-0">
        <dt className="text-small text-fg-2">{label}</dt>
        <dd className="m-0 mt-1 text-h2 text-fg">{value}</dd>
        {detail && <dd className="m-0 mt-1 text-small text-fg-2">{detail}</dd>}
      </dl>
      {action && (
        <Link
          to={action.to}
          className={cx(
            "inline-flex min-h-11 items-center self-start rounded-sm text-body font-semibold text-accent-strong underline-offset-4 hover:underline",
            GLASS_FOCUS,
          )}
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}

export default StatCard;
