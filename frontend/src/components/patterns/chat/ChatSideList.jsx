import { useState } from "react";
import { GLASS_FOCUS, cx } from "../../ui";
import { PlusIcon, SearchIcon } from "../../icons";

/*
 * Recent chats, in a quiet glass list beside the thread. Wide screens only
 * (from lg), where it is the only way to them: the page bar's buttons for the
 * same list and for a new chat are for narrower screens (`lg:hidden`).
 * `items` are `{ id, title, note, active }`, newest first; `note` is an
 * optional second line, the open one is marked. `onSelect(id)` opens a chat,
 * `onNew` starts one, named `newLabel` (the New button shows only with both,
 * so it is never a nameless icon); `newBusy` marks it aria-disabled, so it
 * keeps the focus while the page's handler ignores the press. `searchLabel`
 * adds a field that keeps the titles holding what is typed, and `noMatchLabel`
 * says that none does. `emptyLabel` shows when there are none yet, `footer`
 * under everything.
 */
export function ChatSideList({
  label, items, onSelect, onNew, newLabel, newBusy = false, searchLabel, noMatchLabel, emptyLabel, footer,
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = wanted ? items.filter((item) => item.title.toLowerCase().includes(wanted)) : items;
  return (
    <nav
      aria-label={label}
      className="glass hidden max-h-full min-h-0 w-64 shrink-0 flex-col self-start rounded-panel p-3 lg:flex"
    >
      <h2 className="px-3 pt-1 pb-2 text-caption font-medium text-fg-2">{label}</h2>
      {searchLabel && items.length > 0 && (
        <div className="relative mb-2">
          <SearchIcon mono size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="min-h-11 w-full rounded-full border border-line-strong bg-transparent py-2 pr-3 pl-9 text-small text-fg placeholder:text-fg-3 focus:border-accent focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
      )}
      {items.length === 0 && emptyLabel && <p className="px-3 py-2 text-small text-fg-2">{emptyLabel}</p>}
      {/* There before it speaks, so a search that finds nothing is read out. */}
      {searchLabel && (
        <div role="status">
          {items.length > 0 && shown.length === 0 && <p className="px-3 py-2 text-small text-fg-2">{noMatchLabel}</p>}
        </div>
      )}
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {shown.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={item.active ? "true" : undefined}
              className={cx(
                "block min-h-11 w-full rounded-xl px-3 py-2.5 text-left text-small text-fg",
                "transition-colors duration-150 ease-out motion-reduce:transition-none",
                // One or the other: a hover fill would take the chosen one's place.
                item.active ? "bg-(--item-chosen) font-semibold" : "hover:bg-(--control-hover)",
                GLASS_FOCUS,
              )}
            >
              <span className="block truncate">{item.title}</span>
              {item.note && (
                <>
                  {" "}
                  <span className="block truncate text-caption font-normal text-fg-2">{item.note}</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
      {onNew && newLabel && (
        <button
          type="button"
          onClick={onNew}
          aria-disabled={newBusy || undefined}
          className={cx(
            "mt-1 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-small font-semibold text-accent",
            "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
            "aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
            GLASS_FOCUS,
          )}
        >
          <PlusIcon mono size={16} />
          {newLabel}
        </button>
      )}
      {footer && (
        <p className="m-0 mt-2 border-t border-line px-3 pt-3 pb-1 text-caption text-fg-2 [overflow-wrap:anywhere]">
          {footer}
        </p>
      )}
    </nav>
  );
}

export default ChatSideList;
