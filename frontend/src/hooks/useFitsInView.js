import { useEffect, useState } from "react";

// The nearest ancestor that scrolls vertically, or null for the window.
function scrollParent(node) {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === "auto" || overflowY === "scroll") return el;
  }
  return null;
}

/*
 * Whether the element in `ref` fits in the visible height of the area that
 * scrolls it (the shell's main, or the window), less `margin` pixels and
 * less the area's scroll-padding at the top and the bottom (the shell's main
 * runs on behind the floating header and the floating menu and keeps their
 * room as scroll padding). It is
 * measured again whenever the element or that area changes size (panels
 * that load or hide, a window resized). It stays false until the first
 * measurement, and where ResizeObserver is missing.
 */
export function useFitsInView(ref, margin) {
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const scroller = scrollParent(node);
    const measure = () => {
      const style = scroller ? getComputedStyle(scroller) : null;
      const inset = style
        ? (parseFloat(style.scrollPaddingTop) || 0) + (parseFloat(style.scrollPaddingBottom) || 0)
        : 0;
      const visible = (scroller ? scroller.clientHeight : window.innerHeight) - inset;
      const height = node.offsetHeight;
      setFits(height > 0 && height <= visible - margin);
    };
    // A new observer reports each observed element once, so this also
    // makes the first measurement.
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (scroller) observer.observe(scroller);
    else window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref, margin]);

  return fits;
}
