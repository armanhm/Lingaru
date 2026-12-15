import { useId } from "react";

/*
 * One group of settings: a small heading and an optional plain line straight
 * on the sky (on-sky text, fg), then one glass panel holding the rows. A field
 * that is really a small form (a password change, notes, interests) sits in
 * the same panel as a block of its own, padded like a row.
 */
export function SettingsGroup({ title, description, children }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-7">
      <h3 id={headingId} className="m-0 mb-1 ml-1 text-body font-semibold text-fg">
        {title}
      </h3>
      {description && <p className="m-0 mb-2.5 ml-1 text-small text-fg">{description}</p>}
      <div className="glass divide-y divide-line rounded-panel px-4 sm:px-5">{children}</div>
    </section>
  );
}

export default SettingsGroup;
