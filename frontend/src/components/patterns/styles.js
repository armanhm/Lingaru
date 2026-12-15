// Shared classes of the pieces every pattern shares (not one pattern's), in
// their own module so the components' files export components only
// (react-refresh). Named <PIECE>_<NAME>.

import { GLASS_FOCUS } from "../ui/focus";

// Expandable's toggle: a quiet text control on glass ("Show more", "Show
// all 8 questions"), as tall as a touch target, with the glass focus ring.
export const EXPANDABLE_TOGGLE =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-sm bg-transparent p-0 text-small font-medium " +
  `text-accent-strong underline underline-offset-4 ${GLASS_FOCUS}`;

// Expandable's soft bottom edge while clamped: a mask on the clamped block
// alone (never on main or its ancestors), so it has no colour of its own and
// whatever is behind the panel shows through.
export const EXPANDABLE_FADE =
  "overflow-hidden [mask-image:linear-gradient(to_bottom,#000_calc(100%-3rem),transparent)]";

// The clamped block's room around its content: a focus ring (2 px, 2 px
// away) at its top or side edges stays inside the clip. Taken back by
// negative margins, so the content does not move.
export const EXPANDABLE_ROOM = "-mx-1.5 -mt-1.5 px-1.5 pt-1.5";
