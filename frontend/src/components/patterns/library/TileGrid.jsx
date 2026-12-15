import { Children } from "react";

/*
 * The library's grid of tiles, a labelled list: two columns on a phone,
 * three on a tablet, four on wide screens. Each child (a Tile) is one item;
 * false and null children are skipped.
 */
export function TileGrid({ label, children }) {
  return (
    <ul role="list" aria-label={label} className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-4">
      {Children.toArray(children).map((child) => (
        <li key={child.key} className="min-w-0">
          {child}
        </li>
      ))}
    </ul>
  );
}

export default TileGrid;
