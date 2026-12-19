import { useLayoutEffect, useRef, useState } from "react";

/*
 * The width of an element in CSS px, kept up to date as it resizes: put the
 * returned ref on it. 0 until it is laid out (and in tests, which have no
 * layout), so a caller draws its full-size look until then.
 */
export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const read = () => setWidth(node.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export default useWidth;
