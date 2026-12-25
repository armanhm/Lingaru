// The painted pictures of the scenes (scripts/scenes), by the phase the page wears:
// "mountains-day". Only their addresses are in the JavaScript; the browser asks for
// a file when it is drawn (components/sky/SkyBackdrop.jsx).
const FILES = import.meta.glob("../assets/scenes/*.webp", { eager: true, query: "?url", import: "default" });

// Which picture of a scene is shown: the clock's, or always one of the two.
export const SCENE_TIMES = ["auto", "day", "night"];

/** `{ wide, tall }`, the addresses of the two shapes, or null for a phase without a picture. */
export function scenePicture(phase) {
  const [wide, tall] = ["wide", "tall"].map((shape) => FILES[`../assets/scenes/${phase}-${shape}.webp`]);
  return wide && tall ? { wide, tall } : null;
}
