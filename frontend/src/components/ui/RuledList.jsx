import { SheetLine } from "./Sheet";

/**
 * A ranking or any list of name and value, one row per line of the sheet:
 * the rank in the margin, the name, a dotted leader, the value in tabular
 * figures. Place it directly on a `Sheet`.
 *
 * `rows`: `{ rank, name, value, isSelf?, key? }`; `rank` may be any short
 * note (a date in a history list), and `key` is needed when rank and name
 * repeat. The learner's own name is accent-strong and semibold (its value
 * stays plain ink); `selfLabel` (for example "you") adds a text cue so the
 * row does not rely on colour alone. A long name ends in an ellipsis before
 * the cue, which always stays visible; the value is never pushed out.
 */
export function RuledList({ rows, label, selfLabel }) {
  return (
    // role="list": Safari drops list semantics when list styling is removed.
    <ol role="list" aria-label={label} className="m-0 list-none p-0">
      {rows.map((row) => (
        <SheetLine key={row.key ?? `${row.rank}-${row.name}`} as="li" note={row.rank}>
          <div className="flex items-baseline gap-2 text-fg">
            {/* The name truncates; "(you)" never does. */}
            <span
              className={`flex min-w-0 items-baseline ${row.isSelf ? "font-semibold text-accent-strong" : ""}`}
            >
              <span className="min-w-0 truncate">{row.name}</span>
              {row.isSelf && selfLabel && <span className="shrink-0 whitespace-pre">{` (${selfLabel})`}</span>}
            </span>
            <span
              aria-hidden="true"
              className="min-w-0 flex-1 -translate-y-[7px] border-b-2 border-dotted border-pencil opacity-70"
            />
            <span className="shrink-0 whitespace-nowrap tabular-nums">{row.value}</span>
          </div>
        </SheetLine>
      ))}
    </ol>
  );
}
