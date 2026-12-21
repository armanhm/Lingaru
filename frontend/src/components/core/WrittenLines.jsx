import { cx } from "../ui";

/*
 * Short lines written in one after another, each revealed left to right like
 * a pen writing it (`motion-pen`, `stagger` ms apart). With `play` false the
 * lines are simply there. Other props (an aria-label) go to the list.
 */
export default function WrittenLines({ lines, play = false, stagger = 90, className, ...rest }) {
  return (
    <ul role="list" className={cx("m-0 list-none p-0", className)} {...rest}>
      {lines.map((line, i) => (
        <li
          key={i}
          className={cx("w-fit max-w-full break-words", play && "motion-pen")}
          style={play ? { "--motion-delay": `${i * stagger}ms` } : undefined}
        >
          {line}
        </li>
      ))}
    </ul>
  );
}
