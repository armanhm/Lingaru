/*
 * The meta on top of a reading sheet: small chips (a topic, a level, the
 * minutes it takes), then an optional quiet line (`children`, for example a
 * paper's name and the day; the page sets its `lang` when it differs).
 * Empty chips are left out.
 */
export function ReadingMeta({ chips = [], children }) {
  const shown = chips.filter(Boolean);
  if (!shown.length && !children) return null;
  return (
    <div data-reading-meta="" className="mb-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
      {shown.map((chip, i) => (
        <span key={i} className="rounded-full border border-line px-2.5 py-0.5 text-small leading-normal text-fg-2">
          {chip}
        </span>
      ))}
      {children && <span className="min-w-0 text-small leading-normal text-fg-2">{children}</span>}
    </div>
  );
}

export default ReadingMeta;
