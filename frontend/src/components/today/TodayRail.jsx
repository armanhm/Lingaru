import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFitsInView } from "../../hooks/useFitsInView";
import { cx } from "../ui";
import { FocusPanel } from "./FocusPanel";

/*
 * The session page's slim rail, beside the session on wide screens: the plan (`plan`,
 * with its progress and "you are here") and the points practised today.
 * Stats and the personalized word/trap of the day live in the first page's
 * widget board (`WidgetBoard`), keeping the rail compact so it sticks comfortably
 * on ordinary laptop windows (1280 x 800, 1366 x 768).
 *
 * From `lg` the rail stays in view while the session scrolls (sticky), only
 * when it fits in the visible height of the scroll area less the header's
 * and menu's room and its top and bottom gaps. The fit is measured with a
 * target's detail card closed (`data-rail-extra`), so opening one never
 * drops stickiness, and the rail is bounded to `--rail-room` only when an
 * open card overflows it.
 */

const STICKY_TOP = 16;
const STICKY_BOTTOM = 16;
const FIT_OPTIONS = { exclude: "[data-rail-extra]" };

export function TodayRail({ plan, targets, returningMistakes, className }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const { fits: sticky, room, full } = useFitsInView(ref, STICKY_TOP + STICKY_BOTTOM, FIT_OPTIONS);
  const bounded = sticky && detailOpen && full > room;

  return (
    <aside
      ref={ref}
      aria-label={t("today.rail.label")}
      data-sticky={sticky ? "true" : "false"}
      style={bounded ? { "--rail-room": `${room}px` } : undefined}
      className={cx(
        "flex min-w-0 flex-col gap-2.5 lg:self-start",
        sticky && "lg:sticky lg:top-[calc(var(--header-clearance)+1rem)]",
        bounded && "lg:max-h-(--rail-room) lg:overflow-y-auto lg:overscroll-contain",
        className,
      )}
    >
      {plan}
      <FocusPanel targets={targets} returningMistakes={returningMistakes} onOpenChange={setDetailOpen} />
    </aside>
  );
}

export default TodayRail;
