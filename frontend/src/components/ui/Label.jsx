const MAX_ITEMS = 3;

/**
 * The sticker on a notebook cover: a learner's headline numbers. Three lines
 * (96 px, border included) with a double accent frame; place it on a sheet
 * inside `<SheetBlock lines={3}>` so it starts in the text column.
 *
 * `items`: 1 to 3 of `{ caption, value, detail? }`; a fourth is ignored.
 * Text never wraps: a long caption, value or detail ends in an ellipsis
 * inside its own column. The detail line is dropped below `md`.
 */
export function Label({ items }) {
  if (items.length > MAX_ITEMS && import.meta.env.DEV) {
    console.error(`Label shows at most ${MAX_ITEMS} items; the extra ones are ignored.`);
  }
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_ITEMS);
  return (
    <div className="box-border h-24 rounded-[4px] border-[1.5px] border-accent bg-card outline outline-1 outline-offset-[3px] outline-accent">
      <dl
        className="m-0 grid h-full"
        style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
      >
        {shown.map((item, i) => (
          <div
            key={item.caption}
            className={`min-w-0 overflow-hidden border-rule px-2 pt-3.5 md:px-4 ${i === 0 ? "border-l-0" : "border-l"}`}
          >
            <dt className="min-w-0 truncate text-[12.5px] leading-4 text-fg-3">{item.caption}</dt>
            <dd className="m-0 min-w-0">
              <span className="block truncate whitespace-nowrap font-editorial text-[21px] leading-9 text-accent-strong md:text-[30px]">
                {item.value}
              </span>
              {item.detail && (
                <span className="hidden truncate text-[12.5px] leading-4 text-fg-3 md:block">{item.detail}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
