import { useEffect, useState } from "react";

/*
 * Which ends of the row in `ref`, which scrolls sideways, hide more of it:
 * `{ start, end }`, start true once it is scrolled away from its left edge,
 * end true while there is more to the right (so either end can fade out).
 * It is measured again when the row scrolls and when it or its content
 * changes size. Both false until the first measurement; where ResizeObserver
 * is missing, scrolling still measures it.
 */
export function useScrollEdges(ref) {
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => {
      const start = node.scrollLeft > 1;
      const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
      setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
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

  return edges;
}

/* Whether the row in `ref` has more of it to the right than it shows. */
export function useScrollMore(ref) {
  return useScrollEdges(ref).end;
}
