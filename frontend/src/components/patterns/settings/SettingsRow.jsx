import { cx } from "../../ui";

/*
 * One row in a SettingsGroup: the label on the left, with an optional plain
 * line (`hint`) under it, and the control on the right; on a phone the control
 * goes under the label. With `htmlFor` the label is a <label> for the control
 * of that id; a control that names itself (Segmented, Stepper) needs none.
 * A hint that describes the control carries its own id for aria-describedby.
 */
export function SettingsRow({ label, hint, control, htmlFor }) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className={cx("block text-body text-fg", htmlFor && "cursor-pointer")}>
          {label}
        </Label>
        {hint && <div className="mt-0.5 text-small text-fg-2">{hint}</div>}
      </div>
      <div className="min-w-0 shrink-0 sm:max-w-[60%]">{control}</div>
    </div>
  );
}

export default SettingsRow;
