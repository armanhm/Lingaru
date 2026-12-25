import { useId, useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import { showRow } from "./lists";
import { PLACES, PLACE_ICONS, pageFor } from "./places";

/*
 * The pages of a place, in a second glass panel beside the left menu
 * (SideMenu.jsx): the place's name, how many pages it has, each page with its
 * icon and a few words, and last the overview, the place's own page.
 *
 *   id           what the place's button names in aria-controls
 *   place        the place's key
 *   pages        its pages for this learner (hubPagesForUser)
 *   current      the path one is on, normalised, so the panel can mark its page
 *   onChoose     called on every choice, before the page changes
 *   onFocusLost  called with the place when the panel goes while the focus is in
 *                it (Back): the last moment to move it before the body has it
 *
 * It is never a child of .side-menu: glass inside glass sees no page behind it.
 * Its measures are in index.css (.side-panel).
 */

const ROW = cx(
  "side-panel-row flex items-center gap-3 rounded-lg px-1.5 py-1.5",
  "[text-shadow:var(--menu-label-shadow)] transition-colors duration-150 ease-out motion-reduce:transition-none",
  GLASS_FOCUS,
);

function Row({ to, icon: Icon, name, hint, mark, ...props }) {
  return (
    <li>
      <Link
        to={to}
        aria-current={mark}
        className={cx(
          ROW,
          mark
            ? "bg-(--item-chosen) text-(--menu-label-on)"
            : "text-(--menu-label) hover:bg-(--menu-hover) hover:text-(--menu-label-on)",
        )}
        {...props}
      >
        {/* No tint on the chosen row: on both, the accent of a dark theme is too weak. */}
        <span className={cx("side-tile flex flex-none items-center justify-center rounded-md text-accent", !mark && "bg-(--menu-hover)")}>
          <Icon mono size={20} />
        </span>{" "}
        <span className="min-w-0">
          <span className="block font-medium text-(--menu-label-on)">{name}</span>{" "}
          {hint && <span className="block text-small">{hint}</span>}
        </span>
      </Link>
    </li>
  );
}

export default function SidePanel({ id, place, pages, current, onChoose, onFocusLost }) {
  const { t } = useTranslation();
  const title = useId();
  const name = t(`shell.places.${place}`);
  const home = PLACES.find(({ key }) => key === place).to;
  const page = pageFor(current, pages);
  const box = useRef(null);
  const list = useRef(null);

  // It opens with the marked page in sight; after that the list is the learner's.
  useLayoutEffect(() => {
    showRow(list.current, list.current.querySelector("[aria-current]"));
  }, [place]);

  // React runs this while the rows are still in the document.
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el.contains(document.activeElement)) onFocusLost?.(place);
    };
  }, [place, onFocusLost]);

  return (
    <div ref={box} id={id} role="group" aria-labelledby={title} className="side-panel glass-menu fixed z-40">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip rounded-[inherit]">
        <div className="flex-none px-5 pt-4 pb-2 [text-shadow:var(--menu-label-shadow)]">
          <p id={title} className="m-0 text-h3 text-(--menu-label-on)">
            {name}
          </p>
          <p className="m-0 text-small text-(--menu-label)">{t("shell.side.pageCount", { count: pages.length })}</p>
        </div>
        {/* A list of its own for each place, so it starts at its top. */}
        <ul
          ref={list}
          key={place}
          role="list"
          className="scroll-area m-0 flex min-h-0 list-none flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain scroll-py-2.5 p-2.5 pt-1"
        >
          {pages.map(({ to, labelKey, hintKey, icon }) => (
            <Row
              key={to}
              to={to}
              icon={icon}
              name={t(labelKey)}
              hint={t(hintKey)}
              mark={page?.to === to ? (current === to ? "page" : "true") : undefined}
              onClick={onChoose}
            />
          ))}
          <Row
            to={home}
            icon={PLACE_ICONS[place]}
            name={t("shell.side.overview")}
            aria-label={t("shell.side.overviewOf", { place: name })}
            mark={current === home ? "page" : undefined}
            onClick={onChoose}
          />
        </ul>
      </div>
    </div>
  );
}
