import { useEffect, useState } from "react";

const rootSize = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

/*
 * The width of the element in `ref`, kept up with its size, in pixels of a
 * page whose text is at its normal size: with a browser text twice as large, a
 * column of 800 px counts as 400. What is laid out with it and written in rem
 * then grows with the text and never runs into itself. 0 until it is measured,
 * which is before the first paint. Where ResizeObserver is missing (tests),
 * `fallback`.
 */
export function useWidth(ref, fallback) {
  const [width, setWidth] = useState(() => (typeof ResizeObserver === "undefined" ? fallback : 0));
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width / rootSize())));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** A length of such a layout as CSS. */
export const rem = (px) => `${(px / 16).toFixed(4)}rem`;
