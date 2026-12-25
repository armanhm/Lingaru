import { Easing, interpolate } from "remotion";

const settle = Easing.bezier(0.3, 0.7, 0.2, 1);
const progress = (frame, start, frames, easing) =>
  interpolate(frame, [start, start + frames], [0, 1], {
    easing,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

// From 0 to 1 between `start` and `start + frames`: slowing down, steady, falling, or
// from rest to rest.
export const ease = (frame, start, frames) => progress(frame, start, frames, settle);
export const steady = (frame, start, frames) => progress(frame, start, frames);
export const fall = (frame, start, frames) => progress(frame, start, frames, Easing.in(Easing.quad));
export const glide = (frame, start, frames) => progress(frame, start, frames, Easing.inOut(Easing.quad));
