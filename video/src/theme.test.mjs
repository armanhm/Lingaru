import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { colours, MIN_TEXT, SHAPES, tenses } from "./theme.mjs";

const tokens = JSON.parse(readFileSync(new URL("../../frontend/src/design/tokens.json", import.meta.url), "utf8"));
const { day } = tokens.sky.phases;
const sheet = tokens.sky.sheet.light;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (channels) =>
  channels
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
const hue = (hex) => {
  const [r, g, b] = rgb(hex);
  return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
};
// The panel as seen: its fill over the darkest part of the sky behind it.
const panel = rgb(sheet.fill).map((c, i) => sheet.alpha * c + (1 - sheet.alpha) * rgb(day.field)[i]);

test("the colours are the app's", () => {
  assert.deepEqual(colours.sky, day);
  assert.deepEqual(colours.panel, sheet);
  assert.equal(colours.text, tokens.semantic.fg.light);
  assert.equal(colours.quiet, tokens.semantic["fg-3"].light);
  assert.equal(tenses["passe-compose"].colour, tokens.semantic.accent.light);
});

test("both tenses are readable on the panel, and the panel's white on them", () => {
  for (const { colour } of Object.values(tenses)) {
    assert.ok(contrast(rgb(colour), panel) >= 4.5);
    assert.ok(contrast(rgb(colour), rgb(colours.onTense)) >= 4.5);
  }
});

test("imparfait is warm and far from the accent", () => {
  const warm = hue(tenses.imparfait.colour);
  const apart = Math.abs(warm - hue(tenses["passe-compose"].colour));
  assert.ok(warm >= 10 && warm <= 45, `hue ${warm}`);
  assert.ok(Math.min(apart, 360 - apart) >= 120);
});

test("captions are readable on the sky", () => {
  for (const colour of [day.field, day.ground, day.glow]) assert.ok(contrast(rgb(colours.text), rgb(colour)) >= 4.5);
});

test("the safe areas", () => {
  const { "16x9": landscape, "9x16": portrait } = SHAPES;
  assert.deepEqual([landscape.width, landscape.height], [1920, 1080]);
  assert.deepEqual([portrait.width, portrait.height], [1080, 1920]);
  assert.deepEqual(landscape.safe, { top: 54, right: 1920 - 96, bottom: 1080 - 54, left: 96 });
  assert.deepEqual(portrait.safe, {
    top: Math.ceil(1920 * 0.12),
    right: 1080 - 64,
    bottom: Math.floor(1920 * 0.78),
    left: 64,
  });
});

test("the panel and the caption stay in the safe area and do not touch", () => {
  for (const { safe, panel: box, caption } of Object.values(SHAPES)) {
    assert.ok(box.left >= safe.left && box.right <= safe.right && box.top >= safe.top);
    assert.ok(box.bottomTall <= safe.bottom);
    assert.ok(caption.top > box.bottom);
    // Room for the longest caption the shape is made for.
    assert.ok(caption.top + caption.lines * caption.size * 1.3 <= safe.bottom);
    assert.ok(caption.size >= 60, "captions are read on a phone, without sound");
    assert.ok(caption.left >= safe.left && caption.right <= safe.right);
  }
  assert.equal(MIN_TEXT, 44);
});
