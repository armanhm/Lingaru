/**
 * A text with a phone form and a desktop form: `short` below `md`, `full`
 * from `md`. Only the visible one is read by assistive technology (the other
 * is display: none). Without `short`, `full` is rendered as is.
 */
export function ShortOnPhone({ full, short }) {
  if (short === undefined || short === null) return full;
  return (
    <>
      <span className="md:hidden">{short}</span>
      <span className="hidden md:inline">{full}</span>
    </>
  );
}
