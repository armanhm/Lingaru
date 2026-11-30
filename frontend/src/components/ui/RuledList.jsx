import { MarginNote } from "./Sheet";

/**
 * A ranking or any list of name and value on a sheet: an optional note in
 * red pen at the start of each row (the rank, or a date in a history list),
 * the name, a dotted leader, the value in tabular figures. The notes share
 * one column, as wide as the widest note, so the names line up.
 *
 * `rows`: `{ rank?, name, value, isSelf?, key? }`; `rank` may be any short
 * note, and `key` is needed when rank and name repeat. The learner's own name
 * is accent-strong and semibold (its value stays plain ink); `selfLabel` (for
 * example "you") adds a text cue so the row does not rely on colour alone. A
 * long name ends in an ellipsis before the cue, which always stays visible;
 * the value is never pushed out.
 */
export function RuledList({ rows, label, selfLabel }) {
  const ranked = rows.some((row) => row.rank !== undefined && row.rank !== null);
  return (
    // role="list": Safari drops list semantics when list styling is removed.
    <ol
      role="list"
      aria-label={label}
      className={`m-0 grid list-none gap-x-3 p-0 ${ranked ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]"}`}
    >
      {rows.map((row) => (
        <li
          key={row.key ?? `${row.rank}-${row.name}`}
          className={`grid grid-cols-subgrid items-baseline py-1.5 ${ranked ? "col-span-2" : ""}`}
        >
          {ranked && <MarginNote full={row.rank} />}
          <div className="flex min-w-0 items-baseline gap-2 text-fg">
            {/* The name truncates; "(you)" never does. */}
            <span
              className={`flex min-w-0 items-baseline ${row.isSelf ? "font-semibold text-accent-strong" : ""}`}
            >
              <span className="min-w-0 truncate">{row.name}</span>
              {row.isSelf && selfLabel && <span className="shrink-0 whitespace-pre">{` (${selfLabel})`}</span>}
            </span>
            <span
              aria-hidden="true"
              className="min-w-0 flex-1 -translate-y-[5px] border-b-2 border-dotted border-pencil opacity-70"
            />
            <span className="shrink-0 whitespace-nowrap tabular-nums">{row.value}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
