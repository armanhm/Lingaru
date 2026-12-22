import { useRef } from "react";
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
 * in it is ever out of reach; a taller rail scrolls with the page. Below `lg`
 * Today places the rail after the session while MobilePlanBar sits above it.
 */

const STICKY_TOP = 16;
const STICKY_BOTTOM = 16;

export function TodayRail({ plan, targets, returningMistakes, className }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { streak, due, word } = useHomeData();
  const ref = useRef(null);
  const sticky = useFitsInView(ref, STICKY_TOP + STICKY_BOTTOM);
  const examTo = isTcfLearner(user) ? "/report" : "/exam-prep";

  return (
    <aside
      ref={ref}
      aria-label={t("today.rail.label")}
      data-sticky={sticky ? "true" : "false"}
      className={cx("flex min-w-0 flex-col gap-2.5 lg:self-start", sticky && "lg:sticky lg:top-[calc(var(--header-clearance)+1rem)]", className)}
    >
      {plan}
      <FocusPanel targets={targets} returningMistakes={returningMistakes} />
      <RailStats streak={streak} due={due} examDate={user?.tcf_exam_date} examTo={examTo} />
      <WordPanel word={word} compact />
    </aside>
  );
}

export default TodayRail;
