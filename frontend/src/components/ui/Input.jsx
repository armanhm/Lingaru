import { forwardRef } from "react";
import { cx } from "./cx";

export const CONTROL =
  "w-full min-h-11 rounded-md glass-control text-fg px-3 text-body " +
  "placeholder:text-fg-3 transition-colors duration-150 ease-out " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas " +
  "aria-invalid:border-err disabled:opacity-50 disabled:cursor-not-allowed";

// The round glass field, for a field set beside round controls (the
// dictionary search beside its button): fully rounded, exactly as tall as a
// button (44 px), and one focus ring around the edge, with no offset ring,
// which on glass would draw a second outline. A placeholder that does not
// fit ends in an ellipsis instead of a cut letter.
export const GLASS_CONTROL =
  "w-full h-11 rounded-full glass-control text-fg px-4 text-body text-ellipsis " +
  "placeholder:text-fg-3 transition-colors duration-150 ease-out " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "aria-invalid:border-err disabled:opacity-50 disabled:cursor-not-allowed";

/**
 * Paper text input. 16 px text, so iOS does not zoom on focus. `variant`
 * "glass" is the round glass field (GLASS_CONTROL); the default is the
 * ordinary field.
 */
export const Input = /* @__PURE__ */ forwardRef(function Input(
  { className, type = "text", variant, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={cx(variant === "glass" ? GLASS_CONTROL : cx(CONTROL, "py-2"), className)}
      {...props}
    />
  );
});
