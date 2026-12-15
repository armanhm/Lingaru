import { useId } from "react";
import { cx } from "../../ui";

/*
 * One group of settings: one glass panel, its small heading and an optional
 * plain line at the top of the panel (the panel header, fg and fg-2 on glass),
 * then the rows. A field that is really a small form (a password change,
 * notes, interests) sits in the same panel as a block of its own, padded like
 * a row. `tone="danger"` edges the panel in the error colour, for actions
 * that cannot be undone.
 *
 * The heading is inside the panel so a section's column begins with a glass
 * edge, level with the section list beside it (SettingsLayout): nothing of a
 * group stands on the sky above its panel.
 *
 * `level` is the heading's level: 3 under SettingsLayout (its h1 and the
 * section's h2), the default; a form-like page outside it (a note editor
 * under its own h1) passes 2, so no level is skipped. The look stays.
 *
 * The panel is glass (a backdrop filter): a fixed overlay (a toast, a dialog)
 * belongs outside the group, never among its children.
 */
const HEADINGS = { 2: "h2", 3: "h3", 4: "h4" };

export function SettingsGroup({ title, description, tone, level = 3, children }) {
  const headingId = useId();
  const Heading = HEADINGS[level] ?? "h3";
  return (
    <section
      aria-labelledby={headingId}
      data-settings-group=""
      className={cx(
        "glass mb-7 rounded-panel",
        tone === "danger" && "outline-2 -outline-offset-1 outline-err",
      )}
    >
      <header data-settings-group-header="" className="px-4 pt-4 sm:px-5 sm:pt-5">
        <Heading id={headingId} className="m-0 text-body font-semibold text-fg">
          {title}
        </Heading>
        {description && <p className="m-0 mt-0.5 text-small text-fg-2">{description}</p>}
      </header>
      <div className="divide-y divide-line px-4 pb-1 sm:px-5">{children}</div>
    </section>
  );
}

export default SettingsGroup;
