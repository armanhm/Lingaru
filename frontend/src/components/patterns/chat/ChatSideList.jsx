import { GLASS_FOCUS, cx } from "../../ui";
import { PlusIcon } from "../../icons";

/*
 * Recent chats, in a quiet glass list beside the thread. Wide screens only
 * (from lg): on a phone the page bar opens the same list. `items` are
 * `{ id, title, active }`, newest first; the open one is marked. `onSelect(id)`
 * opens a chat, `onNew` starts one, named `newLabel` (the New button shows
 * only with both, so it is never a nameless icon). `emptyLabel` shows when
 * there are none yet.
 */
export function ChatSideList({ label, items, onSelect, onNew, newLabel, emptyLabel }) {
  return (
    <nav
      aria-label={label}
      className="glass hidden max-h-full min-h-0 w-64 shrink-0 flex-col self-start rounded-panel p-3 lg:flex"
    >
      <h2 className="px-3 pt-1 pb-2 text-caption font-medium text-fg-2">{label}</h2>
      {items.length === 0 && emptyLabel && <p className="px-3 py-2 text-small text-fg-2">{emptyLabel}</p>}
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={item.active ? "true" : undefined}
              className={cx(
                "block min-h-11 w-full truncate rounded-xl px-3 py-2.5 text-left text-small text-fg",
                "transition-colors duration-150 ease-out motion-reduce:transition-none",
                // One or the other: a hover fill would take the chosen one's place.
                item.active ? "bg-(--item-chosen) font-semibold" : "hover:bg-(--control-hover)",
                GLASS_FOCUS,
              )}
            >
              {item.title}
            </button>
          </li>
        ))}
      </ul>
      {onNew && newLabel && (
        <button
          type="button"
          onClick={onNew}
          className={cx(
            "mt-1 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-small font-semibold text-accent",
            "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
            GLASS_FOCUS,
          )}
        >
          <PlusIcon mono size={16} />
          {newLabel}
        </button>
      )}
    </nav>
  );
}

export default ChatSideList;
