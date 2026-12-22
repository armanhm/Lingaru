import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { useFitsInView } from "../../hooks/useFitsInView";
import { useHomeData } from "../../hooks/useHomeData";
import { isTcfLearner } from "../../lib/tcf";
import { cx } from "../ui";
import { FocusPanel } from "./FocusPanel";
import { WordPanel } from "./HomePanels";
import { RailStats } from "./RailStats";

/*
 * Today's rail, beside the session on wide screens: the plan (`plan`, with
 * its progress and "you are here"), the points practised today, three
 * clickable numbers on one panel (the streak, the flashcards due and the
 * days to the TCF exam) and the word of the day, compact. Each widget with
 * nothing to show hides itself. The panels are kept small so the rail fits,
 * and sticks, on an ordinary laptop window.
 *
 * From `lg` the rail stays in view while the session scrolls (sticky), but
 * only when it fits in the visible height of the scroll area less the
 * header's and the menu's room and its own top and bottom gaps, so nothing
 * in it is ever out of reach; a taller rail scrolls with the page. The fit is
 * measured with a target's detail card closed (`data-rail-extra`), so
 * opening one never drops the stickiness and the card the learner just
 * opened never scrolls away. Only when an open card makes a sticky rail
 * taller than the room it has is the rail bounded to that room
 * (`--rail-room`) and scrolls on its own, so its last panel stays in reach;
 * a rail that still fits is left whole, so no panel's shadow is clipped. Below `lg` Today places the rail after the session
 * while MobilePlanBar sits above it.
 */

const STICKY_TOP = 16;
const STICKY_BOTTOM = 16;
const FIT_OPTIONS = { exclude: "[data-rail-extra]" };

export function TodayRail({ plan, targets, returningMistakes, className }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { streak, due, word } = useHomeData();
  const ref = useRef(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const { fits: sticky, room, full } = useFitsInView(ref, STICKY_TOP + STICKY_BOTTOM, FIT_OPTIONS);
  const bounded = sticky && detailOpen && full > room;
  const examTo = isTcfLearner(user) ? "/report" : "/exam-prep";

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
      <RailStats streak={streak} due={due} examDate={user?.tcf_exam_date} examTo={examTo} />
      <WordPanel word={word} compact />
    </aside>
  );
}

export default TodayRail;
