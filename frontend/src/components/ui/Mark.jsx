// The one hand-drawn loop every earned mark uses (the curve of the first
// look's `m-tb` symbol), so a row of marks looks like one pen.
const LOOP = "M9 34C6 18 18 6 33 6c15 0 25 11 23 26-2 15-14 25-28 24C16 55 8 47 9 36";

/**
 * The drawing of an earned mark on its own: the pen loop around `word` (serif
 * italic, 25 px in the 64 px drawing; 17 px when longer than three
 * characters; 13 px when it has more than four wide characters, so "20/20"
 * fits inside the loop while "30 j." stays the size of "7 j."; spaces and
 * full stops are narrow). Decoration, hidden from assistive technology.
 * `className` sizes it. The pen is the theme's (`stroke-pen`, `fill-pen`) unless
 * `loopClassName` and `wordClassName` name another colour, as on the
 * notebook covers' labels, which keep their day colours at night.
 */
export function MarkWord({ word, className, loopClassName = "stroke-pen", wordClassName = "fill-pen" }) {
  const length = word ? word.length : 0;
  const tiny = (word ? word.replace(/[\s.]/g, "").length : 0) > 4;
  const small = length > 3;
  const fontSize = tiny ? 13 : small ? 17 : 25;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className}>
      <path d={LOOP} fill="none" strokeWidth="1.8" strokeLinecap="round" className={loopClassName} />
      <text
        x="32"
        y={tiny ? 37 : small ? 38 : 41}
        textAnchor="middle"
        fontStyle="italic"
        fontSize={fontSize}
        className={`${wordClassName} font-editorial`}
      >
        {word}
      </text>
    </svg>
  );
}

/**
 * A teacher's mark: a loop in pen around a short French word, with the
 * badge's name and a line of detail under it. 128 px tall.
 *
 * Earned: the loop and `word` (serif italic, 25 px; 17 px when longer than
 * three characters, 13 px with more than four wide characters, as `MarkWord`
 * counts them). Not earned: a dashed pencil circle and no word. The
 * drawing is decoration: the accessible text is `name`, then `detail`.
 */
export function Mark({ word, name, detail, earned }) {
  return (
    <div className="h-32 min-w-0 overflow-hidden pt-1.5 text-[13px] leading-4 text-fg-2">
      {earned ? (
        <MarkWord word={word} className="mb-1 block size-[54px] md:size-[62px]" />
      ) : (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          focusable="false"
          className="mb-1 block size-[54px] md:size-[62px]"
        >
          <circle
            cx="32"
            cy="32"
            r="25"
            fill="none"
            strokeWidth="1.4"
            strokeDasharray="3 5"
            strokeLinecap="round"
            className="stroke-pencil"
          />
        </svg>
      )}
      <b
        className={`block truncate text-[13.5px] leading-[18px] ${earned ? "font-semibold text-fg" : "font-medium text-fg-2"}`}
      >
        {name}
      </b>
      <span className="sr-only">, </span>
      <span className="line-clamp-2">{detail}</span>
    </div>
  );
}
