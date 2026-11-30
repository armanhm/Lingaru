/**
 * Turns an icon's drawing (see defs.js) into a React component.
 *
 * Every icon is one 24 by 24 pen line: the svg sets the stroke, its width,
 * caps and joins, and the colour (`currentColor`), so a node never does.
 * A `pen` node is drawn in the red pen, unless `mono` asks for a single
 * colour (a control that is not ink blue, a disabled control). A `dot`
 * node is filled with its own stroke colour.
 *
 * Props: `size` (px, default 20), `className`, `title` (makes the icon an
 * image with that accessible name; without it the icon is decorative),
 * `mono`. Other props go to the svg.
 */
export function createIcon(name, nodes) {
  function Icon({ size = 20, className, title, mono = false, ...rest }) {
    const a11y = title ? { role: "img" } : { "aria-hidden": "true" };
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        className={className}
        {...a11y}
        {...rest}
      >
        {title ? <title>{title}</title> : null}
        {nodes.map(([Tag, { pen, dot, ...attrs }], i) => {
          const colour = pen && !mono ? "var(--pp-pen)" : undefined;
          return (
            <Tag
              key={i}
              {...attrs}
              stroke={colour}
              fill={dot ? (colour ?? "currentColor") : undefined}
            />
          );
        })}
      </svg>
    );
  }
  Icon.displayName = name;
  // The drawing, so a test can check each component is wired to its own.
  Icon.nodes = nodes;
  return Icon;
}
