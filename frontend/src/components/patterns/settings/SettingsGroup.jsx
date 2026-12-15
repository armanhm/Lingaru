import { useId } from "react";
import { cx } from "../../ui";

/*
 * One group of settings: a small heading and an optional plain line straight
 * on the sky (on-sky text, fg), then one glass panel holding the rows. A field
 * that is really a small form (a password change, notes, interests) sits in
 * the same panel as a block of its own, padded like a row. `tone="danger"`
 * edges the panel in the error colour, for actions that cannot be undone.
 *
 * `level` is the heading's level: 3 under SettingsLayout (its h1 and the
 * section's h2), the default; a form-like page outside it (a note editor
 * under its own h1) passes 2, so no level is skipped. The look stays.
 */
const HEADINGS = { 2: "h2", 3: "h3", 4: "h4" };

export function SettingsGroup({ title, description, tone, level = 3, children }) {
  const headingId = useId();
  const Heading = HEADINGS[level] ?? "h3";
  return (
    <section aria-labelledby={headingId} className="mb-7">
      <Heading id={headingId} className="m-0 mb-1 ml-1 text-body font-semibold text-fg">
        {title}
      </Heading>
      {description && <p className="m-0 mb-2.5 ml-1 text-small text-fg">{description}</p>}
      <div
        className={cx(
          "glass divide-y divide-line rounded-panel px-4 sm:px-5",
          tone === "danger" && "outline-2 -outline-offset-1 outline-err",
        )}
      >
        {children}
      </div>
    </section>
  );
}

export default SettingsGroup;
