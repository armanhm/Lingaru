import { useEffect, useState } from "react";

/*
 * Whether the row in `ref`, which scrolls sideways, has more of it to the
 * right than it shows (so its end can fade out). It is measured again when
 * the row scrolls and when it or its content changes size. False until the
 * first measurement; where ResizeObserver is missing, scrolling still
 * measures it.
 */
export function useScrollMore(ref) {
  const [more, setMore] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => setMore(node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    let observer;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(node);
      if (node.firstElementChild) observer.observe(node.firstElementChild);
    }
    return () => {
      node.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [ref]);

  return more;
}
