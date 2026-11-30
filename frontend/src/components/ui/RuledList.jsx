import { SheetLine } from "./Sheet";

/**
 * A ranking or any list of name and value, one row per line of the sheet:
 * the rank in the margin, the name, a dotted leader, the value in tabular
 * figures. Place it directly on a `Sheet`.
 *
 * `rows`: `{ rank, name, value, isSelf?, key? }`; `rank` may be any short note
 * (a date in a history list), and `key` is needed when rank and name repeat. The learner's own row is
 * accent-strong and semibold; `selfLabel` (for example "you") adds a text cue
 * so the row does not rely on colour alone. A long name ends in an ellipsis;
 * the value is never pushed out.
 */
export function RuledList({ rows, label, selfLabel }) {
  return (
    // role="list": Safari drops list semantics when list styling is removed.
    <ol role="list" aria-label={label} className="m-0 list-none p-0">
      {rows.map((row) => (
        <SheetLine key={row.key ?? `${row.rank}-${row.name}`} as="li" note={row.rank}>
          <div
            className={`flex items-baseline gap-2 ${row.isSelf ? "font-semibold text-accent-strong" : "text-fg"}`}
          >
            <span className="min-w-0 truncate">
              {row.name}
              {row.isSelf && selfLabel ? ` (${selfLabel})` : ""}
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
