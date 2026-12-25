import { useLayoutEffect, useState } from "react";

const rootSize = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

/*
 * The width of the element in `ref`, kept up with its size, in pixels of a
 * page whose text is at its normal size: with a browser text twice as large, a
 * column of 800 px counts as 400. What is laid out with it and written in rem
 * then grows with the text and never runs into itself. It is measured before the
 * first paint, so nothing is seen to move. Where ResizeObserver is missing
 * (tests), `fallback`.
 */
export function useWidth(ref, fallback) {
  const [width, setWidth] = useState(() => (typeof ResizeObserver === "undefined" ? fallback : 0));
  useLayoutEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return undefined;
    const read = (px) => setWidth(Math.floor(px / rootSize()));
    const style = getComputedStyle(ref.current);
    read(ref.current.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    const observer = new ResizeObserver(([entry]) => read(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** A length of such a layout as CSS. */
export const rem = (px) => `${(px / 16).toFixed(4)}rem`;
