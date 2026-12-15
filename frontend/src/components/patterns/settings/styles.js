// Shared classes of the Settings pattern, in their own module so the
// components' files export components only (react-refresh).

// The page's width and room on the sky: the section list and the groups line
// up under the title.
export const SETTINGS_PAGE = "mx-auto w-full max-w-5xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";

// A text field or a select in a row: full width on a phone, a steady column
// beside the label from sm.
export const SETTINGS_FIELD = "w-full sm:w-64";

// An item of the section list. The chosen one is the solid sheet pill with
// bold text; a hovered one only takes a faint tint of that fill (40 %), so
// the two never look alike. Night keeps the same relation on its dark sheet.
// The list keeps a gap between items, so two pills never touch.
export const SETTINGS_ITEM_CHOSEN = "bg-(--sheet-fill) font-semibold shadow-xs";
export const SETTINGS_ITEM_HOVER = "hover:bg-[color-mix(in_srgb,var(--sheet-fill)_40%,transparent)]";
