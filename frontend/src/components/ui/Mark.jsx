// The one hand-drawn loop every earned mark uses (the curve of the first
// look's `m-tb` symbol), so a row of marks looks like one pen.
const LOOP = "M9 34C6 18 18 6 33 6c15 0 25 11 23 26-2 15-14 25-28 24C16 55 8 47 9 36";

/**
 * A teacher's mark: a loop in pen around a short French word, with the
 * badge's name and a line of detail under it. Four lines (128 px) tall.
 *
 * Earned: the loop and `word` (serif italic, 25 px; 17 px when longer than
 * three characters). Not earned: a dashed pencil circle and no word. The
 * drawing is decoration: the accessible text is `name`, then `detail`.
 */
export function Mark({ word, name, detail, earned }) {
  const small = word && word.length > 3;
  return (
    <div className="h-32 min-w-0 overflow-hidden pt-1.5 text-[13px] leading-4 text-fg-2">
      <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        focusable="false"
        className="mb-1 block size-[54px] md:size-[62px]"
      >
        {earned ? (
          <>
            <path
              d={LOOP}
              fill="none"
              strokeWidth="1.8"
              strokeLinecap="round"
              className="stroke-pen"
            />
            <text
              x="32"
              y={small ? 38 : 41}
              textAnchor="middle"
              fontFamily="Instrument Serif, serif"
              fontStyle="italic"
              fontSize={small ? 17 : 25}
              className="fill-pen"
            >
              {word}
            </text>
          </>
        ) : (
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
        )}
      </svg>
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
