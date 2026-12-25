import tokens from "../../frontend/src/design/tokens.json" with { type: "json" };

// The colours are the app's, read from its tokens: the daytime sky and its reading sheet.
export const colours = {
  sky: tokens.sky.phases.day,
  panel: tokens.sky.sheet.light,
  panelEdge: tokens.sky.glass.light.edge,
  text: tokens.semantic.fg.light,
  quiet: tokens.semantic["fg-3"].light,
  axis: tokens.semantic.line.light,
  canvas: tokens.semantic.canvas.light,
  onTense: tokens.semantic["on-accent"].light,
};

// The pair every video is built on. The app has no colours for the two tenses, so the
// warm one is defined here. The sign is always the same: a bar for what was going on,
// a point for what happened.
export const tenses = {
  imparfait: { name: "imparfait", colour: "#B04A12", sign: "bar" },
  "passe-compose": { name: "passé composé", colour: tokens.semantic.accent.light, sign: "point" },
};

// In these scenes the big sentence on screen is the caption, so none is shown below.
export const OWN_CAPTION = ["example", "timeline"];

export const FONT = "Onest Variable";
export const MIN_TEXT = 44;

// The address shown at the end. Fill it in when the app is online again.
export const ADDRESS = null;

// Both shapes, in pixels. `safe` is what the social apps leave free. The panel is short
// when a caption sits under it, tall when its own sentence is the caption. `strip` is how
// far the line of time runs above the foot of the panel. A caption starts where the text of
// the panel starts and may go on to the edge of the safe area.
export const SHAPES = {
  "16x9": {
    name: "16x9",
    width: 1920,
    height: 1080,
    safe: { left: 96, top: 54, right: 1824, bottom: 1026 },
    panel: { left: 96, top: 72, right: 1824, bottom: 804, bottomTall: 1008, padding: 88, radius: 56 },
    caption: { left: 184, right: 1824, top: 846, size: 60, lines: 2 },
    strip: { short: 164, tall: 220 },
  },
  "9x16": {
    name: "9x16",
    width: 1080,
    height: 1920,
    safe: { left: 64, top: 231, right: 1016, bottom: 1497 },
    panel: { left: 64, top: 236, right: 1016, bottom: 1192, bottomTall: 1400, padding: 64, radius: 56 },
    caption: { left: 128, right: 1016, top: 1238, size: 60, lines: 3 },
    strip: { short: 200, tall: 236 },
  },
};
