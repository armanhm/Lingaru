// The exam's buttons (and links that look like them), flat and in the exam's
// own colours.
import { cx } from "../ui/cx";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";
export const PRIMARY = cx(
  BUTTON,
  "border-exam-accent bg-exam-accent text-white",
  "disabled:cursor-not-allowed disabled:border-exam-line disabled:bg-exam-pane disabled:text-exam-ink-2",
);
export const SECONDARY = cx(BUTTON, "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame");
