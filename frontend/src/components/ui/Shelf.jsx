import { Children } from "react";

/**
 * A shelf of notebooks: a list named `label`, each child (usually a
 * NotebookCover) in its own item, laid out on the canvas in a grid.
 *
 * The number across follows the shelf's own width rather than the window's,
 * because the sidebar takes 240 px from md up: 2 across below 512 px (every
 * phone), then 3, 4 from 672 px, 5 from 896 px and 6 from 1024 px, so a cover
 * stays about 150 to 180 px wide on a desktop. Each item is a column the
 * height of its row, so a cover that grows for a long label keeps the row's
 * bottoms in line. `role="list"` keeps the list semantics that Safari drops
 * from a `list-none` list.
 */
export function Shelf({ label, children }) {
  return (
    <div className="@container">
      <ul
        role="list"
        aria-label={label}
        className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-4 p-0 @lg:grid-cols-3 @lg:gap-x-4 @lg:gap-y-5 @2xl:grid-cols-4 @4xl:grid-cols-5 @5xl:grid-cols-6"
      >
        {Children.toArray(children).map((child) => (
          <li key={child.key} className="flex min-w-0 flex-col">
            {child}
          </li>
        ))}
      </ul>
    </div>
  );
}
