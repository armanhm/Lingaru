import { useEffect, useState } from "react";

// The nearest ancestor that scrolls vertically, or null for the window.
function scrollParent(node) {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === "auto" || overflowY === "scroll") return el;
  }
  return null;
}

// The height of the elements inside `node` that match `selector`, with their
// vertical margins.
function excludedHeight(node, selector) {
  if (!selector) return 0;
  let total = 0;
  for (const el of node.querySelectorAll(selector)) {
    const style = getComputedStyle(el);
    total += el.offsetHeight + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  }
  return total;
}

/*
 * Whether the element in `ref` fits in the visible height of the area that
 * scrolls it (the shell's main, or the window), less `margin` pixels and
 * less the area's scroll-padding at the top and the bottom (the shell's main
 * runs on behind the floating header and the floating menu and keeps their
 * room as scroll padding), that room in pixels (`room`), and the element's
 * full height with everything in it (`full`).
 *
 * The elements inside it that match `exclude` are left out of its height,
 * so a part that opens on demand (a detail card) never changes the answer:
 * the element is measured as it is with that part closed. Its full content
 * height (scrollHeight) is used, so a bounded element is measured whole.
 *
 * It is measured again whenever the element or that area changes size
 * (panels that load or hide, a window resized). `fits` stays false until
 * the first measurement, and where ResizeObserver is missing.
 */
export function useFitsInView(ref, margin, { exclude } = {}) {
  const [state, setState] = useState({ fits: false, room: 0, full: 0 });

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
      const room = Math.max(0, visible - margin);
      const full = Math.max(node.offsetHeight, node.scrollHeight || 0);
      const height = full - excludedHeight(node, exclude);
      const fits = height > 0 && height <= room;
      setState((prev) =>
        prev.fits === fits && prev.room === room && prev.full === full ? prev : { fits, room, full },
      );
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
  }, [ref, margin, exclude]);

  return state;
}
