import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { ChevronDownIcon } from "../icons";
import { EXPANDABLE_FADE, EXPANDABLE_ROOM, EXPANDABLE_TOGGLE } from "./styles";

/*
 * A long block on a page that shows a part, and the rest on demand: a quiet
 * toggle under it ("Show more", or the page's own words such as "Show all 8
 * questions"), "Show less" when open. The toggle carries `aria-expanded` and
 * `aria-controls` (the list or the clamped block), the glass focus ring, and
 * a chevron that turns (no motion under prefers-reduced-motion). Nothing is
 * stored: the open state lasts while the page is open.
 *
 * Two modes:
 *
 * By items (`items` given): `renderItem(item, { index, hidden, focused })`
 * draws one item, its root taking `hidden`, so a hidden item stays mounted
 * and keeps its state (a half-typed answer, an open thread); `focused` says
 * the item holds focus, for a page that hides items by a rule of its own
 * too (it must not hide that one). `as` is the list's tag
 * ("ul" by default, or "ol") and `listProps` its attributes. Closed, the
 * first `limit` items show; a page with its own rule passes
 * `shown(item, index)`. An item that holds focus is never hidden, whatever
 * the rule says.
 *
 * By height (`maxHeight`, a CSS length, and `children`): content taller than
 * that is clamped, with a soft fade at its bottom edge (EXPANDABLE_FADE, a
 * mask on this block alone, so it has no colour of its own; a fixed overlay
 * never belongs inside the block). Content that fits, or is only a few
 * lines too tall, is left whole: no clip, no fade, no toggle. The block keeps a little room around its content
 * (EXPANDABLE_ROOM), so a focus ring near its edge is never clipped. Focus
 * moving into the clamped part opens it.
 *
 *   moreLabel  a string (by items, or (total, hiddenCount) => string); "Show more"
 *   lessLabel  a string; "Show less"
 *   open, onOpenChange   optional: the page holds the open state
 *   id         the controlled region's id (generated when not given)
 *   className  placement of the whole (margins)
 *
 * Closing shortens the page above the toggle, so the toggle is brought back
 * into view if it left it.
 */
export function Expandable(props) {
  return Array.isArray(props.items) ? <ByItems {...props} /> : <ByHeight {...props} />;
}

// The open state, held here or by the page.
function useOpen(held, onOpenChange) {
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const toggleRef = useRef(null);
  const setOpen = useCallback(
    (next) => {
      if (held === undefined) setOwn(next);
      onOpenChange?.(next);
    },
    [held, onOpenChange],
  );
  const toggle = () => {
    setOpen(!open);
    if (open) requestAnimationFrame(() => toggleRef.current?.scrollIntoView?.({ block: "nearest" }));
  };
  return { open, setOpen, toggle, toggleRef };
}

function ByItems({
  items,
  renderItem,
  limit = 3,
  shown,
  as: List = "ul",
  listProps,
  moreLabel,
  lessLabel,
  open: held,
  onOpenChange,
  id,
  className,
}) {
  const { t } = useTranslation();
  const ownId = useId();
  const listId = id ?? listProps?.id ?? ownId;
  const { open, toggle, toggleRef } = useOpen(held, onOpenChange);
  const listRef = useRef(null);
  // The item that holds focus (its index), kept visible whatever the rule.
  const [focused, setFocused] = useState(-1);

  const onFocus = (event) => {
    const index = [...(listRef.current?.children ?? [])].findIndex((li) => li.contains(event.target));
    setFocused(index);
  };
  const onBlur = (event) => {
    if (!listRef.current?.contains(event.relatedTarget)) setFocused(-1);
  };

  const closedShown = items.map((item, index) => (shown ? Boolean(shown(item, index)) : index < limit));
  const hiddenWhenClosed = closedShown.filter((value, index) => !value && index !== focused).length;
  const visible = (index) => open || closedShown[index] || index === focused;
  const hiddenCount = items.filter((_, index) => !visible(index)).length;

  return (
    <div className={className}>
      <List role="list" {...listProps} id={listId} ref={listRef} onFocus={onFocus} onBlur={onBlur}>
        {items.map((item, index) => renderItem(item, { index, hidden: !visible(index), focused: index === focused }))}
      </List>
      {hiddenWhenClosed > 0 && (
        <Toggle
          ref={toggleRef}
          open={open}
          controls={listId}
          onClick={toggle}
          label={
            open
              ? (lessLabel ?? t("expandable.less"))
              : typeof moreLabel === "function"
                ? moreLabel(items.length, hiddenCount)
                : (moreLabel ?? t("expandable.more"))
          }
        />
      )}
    </div>
  );
}

function ByHeight({ maxHeight, children, moreLabel, lessLabel, open: held, onOpenChange, id, className }) {
  const { t } = useTranslation();
  const ownId = useId();
  const clampId = id ?? ownId;
  const { open, setOpen, toggle, toggleRef } = useOpen(held, onOpenChange);
  const clampRef = useRef(null);
  const contentRef = useRef(null);
  // Whether the content is taller than maxHeight by more than a few lines;
  // a block only a little too tall is simply shown whole.
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const clamp = clampRef.current;
    if (!clamp) return undefined;
    const measure = () => setOverflows(clamp.scrollHeight > toPixels(clamp, maxHeight) + SLACK_PX);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(clamp);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [maxHeight]);

  const clamped = !open && overflows;

  // Focus moving into the part the clamp hides opens it.
  const onFocus = (event) => {
    if (!clamped) return;
    const clamp = clampRef.current;
    const box = clamp.getBoundingClientRect();
    const target = event.target.getBoundingClientRect();
    if (target.bottom > box.bottom - FADE_PX) {
      clamp.scrollTop = 0;
      setOpen(true);
    }
  };

  return (
    <div className={className}>
      <div
        id={clampId}
        ref={clampRef}
        data-expandable-clamp=""
        onFocus={onFocus}
        style={clamped ? { maxHeight } : undefined}
        className={cx(EXPANDABLE_ROOM, clamped && EXPANDABLE_FADE)}
      >
        <div ref={contentRef}>{children}</div>
      </div>
      {overflows && (
        <Toggle
          ref={toggleRef}
          open={open}
          controls={clampId}
          onClick={toggle}
          label={open ? (lessLabel ?? t("expandable.less")) : (moreLabel ?? t("expandable.more"))}
        />
      )}
    </div>
  );
}

// A CSS length (rem, px, min(), vh) in pixels, as laid out inside `host`.
function toPixels(host, length) {
  const probe = document.createElement("div");
  probe.setAttribute("data-expandable-probe", "");
  probe.style.cssText = `position:absolute;visibility:hidden;height:${length}`;
  host.appendChild(probe);
  const px = probe.offsetHeight;
  probe.remove();
  return px;
}

// The fade's height (3rem): an element whose bottom is in it counts as
// hidden. A block taller than maxHeight by less than SLACK_PX (about three
// lines, little more than the toggle itself) is shown whole.
const FADE_PX = 48;
const SLACK_PX = 72;

function Toggle({ ref, open, controls, onClick, label }) {
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onClick}
      className={cx("mt-2", EXPANDABLE_TOGGLE)}
    >
      {label}
      <ChevronDownIcon
        mono
        size={16}
        data-testid="expandable-chevron"
        className={cx(
          "shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none",
          open && "rotate-180",
        )}
      />
    </button>
  );
}

export default Expandable;
