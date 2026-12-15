import { FilterChips } from "../../ui";

/*
 * The top of a library, straight on the sky: the place as a small line
 * (`eyebrow`), a big title and an optional quiet `line` (totals), with the
 * filter chips on the right; on a phone the chips wrap under the title.
 * Everything here is on-sky text (fg), never a muted token.
 *
 * `filters` is `{ options: [{ value, label }], value, onChange, label }`:
 * single-select chips. `titleRef` lets a page move focus to the title (after
 * Retry): the title has tabIndex -1.
 */
export function LibraryHeader({ eyebrow, title, line, filters, titleRef }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="m-0 text-small font-medium text-fg">{eyebrow}</p>}
        <h1 ref={titleRef} tabIndex={-1} className="m-0 mt-1 text-h1 text-fg focus:outline-hidden">
          {title}
        </h1>
        {line && <p className="m-0 mt-2 text-body text-fg">{line}</p>}
      </div>
      {filters && (
        <FilterChips
          label={filters.label}
          options={filters.options.map((o) => ({ key: o.value, label: o.label }))}
          value={filters.value}
          onChange={filters.onChange}
          surface="sky"
          className="sm:max-w-[60%] sm:justify-end"
        />
      )}
    </header>
  );
}

export default LibraryHeader;
