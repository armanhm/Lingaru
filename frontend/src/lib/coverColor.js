// The notebook covers' colours, in shelf order. Each key has two fixed CSS
// variables in index.css: --nb-<key> (the cover) and --nb-<key>-spine.
export const COVER_COLORS = ["navy", "forest", "brick", "slate", "plum", "ochre"];

/**
 * The cover colour of the notebook with this id: always the same key for the
 * same id, and the keys taken in turn, so neighbouring ids differ and any run
 * of ids spreads evenly over the colours. Anything that is not a finite
 * number (NaN, Infinity, undefined) gets the first colour.
 */
export function coverColor(id) {
  const number = Number(id);
  const n = Number.isFinite(number) ? Math.trunc(number) : 0;
  const count = COVER_COLORS.length;
  return COVER_COLORS[((n % count) + count) % count];
}

// The classes for each colour: the cover and its spine, written out in full so
// Tailwind sees every class. A notebook looks the same by day and by night.
export const COVER = {
  navy: "bg-(--nb-navy)",
  forest: "bg-(--nb-forest)",
  brick: "bg-(--nb-brick)",
  slate: "bg-(--nb-slate)",
  plum: "bg-(--nb-plum)",
  ochre: "bg-(--nb-ochre)",
};

export const SPINE = {
  navy: "bg-(--nb-navy-spine)",
  forest: "bg-(--nb-forest-spine)",
  brick: "bg-(--nb-brick-spine)",
  slate: "bg-(--nb-slate-spine)",
  plum: "bg-(--nb-plum-spine)",
  ochre: "bg-(--nb-ochre-spine)",
};
