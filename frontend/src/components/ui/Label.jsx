const MAX_ITEMS = 3;

// Below 18rem (the label's own width, a container query) the columns stack as
// three one-line rows, so the label stays three lines tall and nothing is cut
// off. The `@min-[18rem]:` classes are written out so Tailwind finds them.

function Responsive({ full, short }) {
  if (short === undefined || short === null) return full;
  return (
    <>
      <span className="md:hidden">{short}</span>
      <span className="hidden md:inline">{full}</span>
    </>
  );
}

/**
 * The sticker on a notebook cover: a learner's headline numbers. Three lines
 * (96 px, border included) with a double accent frame; place it on a sheet
 * inside `<SheetBlock lines={3}>` so it starts in the text column.
 *
 * `items`: 1 to 3 of `{ caption, value, detail?, shortCaption?, shortValue?,
 * fit? }`; a fourth is ignored, none renders nothing.
 * - Text never wraps: a long caption, value or detail ends in an ellipsis
 *   inside its own column, except in a `fit` column, which takes the width
 *   its value needs (for a word that must never be cut, such as a level name).
 * - The detail line is dropped below `md`, where `shortCaption` and
 *   `shortValue` (if given) replace the caption and the value.
 * - When the label is narrower than 18rem its columns stack as three rows of
 *   one line each: caption on the left, value on the right.
 */
export function Label({ items }) {
  if (items.length > MAX_ITEMS && import.meta.env.DEV) {
    console.error(`Label shows at most ${MAX_ITEMS} items; the extra ones are ignored.`);
  }
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_ITEMS);
  const cols = shown
    .map((item) => (item.fit ? "minmax(max-content, 1fr)" : "minmax(0, 1fr)"))
    .join(" ");
  return (
    <div className="@container box-border h-24 rounded-[4px] border-[1.5px] border-accent bg-card outline outline-1 outline-offset-[3px] outline-accent">
      <dl
        className={`m-0 grid h-full grid-rows-3 @min-[18rem]:grid-rows-1 @min-[18rem]:grid-cols-(--label-cols)`}
        style={{ "--label-cols": cols }}
      >
        {shown.map((item, i) => (
          <div
            key={item.caption}
            className={`flex min-w-0 items-center justify-between gap-2 overflow-hidden border-rule px-2 @min-[18rem]:block @min-[18rem]:pt-3.5 md:px-4 ${
              i === 0
                ? "border-l-0 border-t-0"
                : `border-t @min-[18rem]:border-t-0 @min-[18rem]:border-l`
            }`}
          >
            <dt className="min-w-0 truncate text-[12.5px] leading-4 text-fg-3">
              <Responsive full={item.caption} short={item.shortCaption} />
            </dt>
            <dd className={`m-0 ${item.fit ? "shrink-0" : "min-w-0"}`}>
              <span
                className={`block whitespace-nowrap font-editorial text-[21px] leading-[30px] text-accent-strong @min-[18rem]:leading-9 md:text-[30px] ${
                  item.fit ? "" : "truncate"
                }`}
              >
                <Responsive full={item.value} short={item.shortValue} />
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
