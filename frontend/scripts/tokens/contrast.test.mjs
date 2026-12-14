import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, composite } from './contrast.mjs';
import { mixHex } from './build.mjs';

const tokens = JSON.parse(
  readFileSync(new URL('../../src/design/tokens.json', import.meta.url), 'utf8'),
);

test('contrastRatio black on white is 21', () => {
  assert.equal(contrastRatio('#000000', '#FFFFFF').toFixed(2), '21.00');
});

test('contrastRatio of identical colours is 1', () => {
  assert.equal(contrastRatio('#FFFFFF', '#FFFFFF'), 1);
});

test('has the full set of contrast pairs', () => {
  assert.ok(tokens.contrastPairs.length >= 14);
});

for (const mode of ['light', 'dark']) {
  for (const { fg, bg, min } of tokens.contrastPairs) {
    test(`${mode}: ${fg} on ${bg} >= ${min}`, () => {
      const ratio = contrastRatio(
        tokens.semantic[fg][mode],
        tokens.semantic[bg][mode],
      );
      assert.ok(ratio >= min, `${fg}/${bg} ${mode} is ${ratio.toFixed(2)}, needs ${min}`);
    });
  }
}

// Ramp steps that existing pages pair through explicit classes (light and
// dark both read the same ramps). A ref is `<ramp>-<step>` or a #RRGGBB literal.
const rampHex = (ref) => {
  if (ref.startsWith('#')) return ref;
  const cut = ref.lastIndexOf('-');
  return tokens.ramps[ref.slice(0, cut)]?.[ref.slice(cut + 1)];
};

test('has ramp contrast pairs', () => {
  assert.ok(tokens.rampContrastPairs.length >= 12);
});

for (const { fg, bg, min } of tokens.rampContrastPairs) {
  test(`ramp: ${fg} on ${bg} >= ${min}`, () => {
    const [a, b] = [rampHex(fg), rampHex(bg)];
    assert.ok(a && b, `unknown ramp ref in ${fg}/${bg}`);
    const ratio = contrastRatio(a, b);
    assert.ok(ratio >= min, `${fg}/${bg} is ${ratio.toFixed(2)}, needs ${min}`);
  });
}

test('composite blends per channel', () => {
  assert.equal(composite('#FFFFFF', 0.5, '#000000'), '#808080');
  assert.equal(composite('#123456', 1, '#FFFFFF'), '#123456');
});

// Every sky background: each phase, each weather, and the glow as drawn
// (the glow colour at its opacity over the field, after the weather mix).
function skyBackgrounds() {
  const out = [];
  for (const [phase, p] of Object.entries(tokens.sky.phases)) {
    for (const w of ['clear', ...Object.keys(tokens.sky.weather)]) {
      const wx = tokens.sky.weather[w];
      const tint = (hex) => (wx ? mixHex(hex, wx.mix, wx.amount) : hex);
      const field = tint(p.field);
      out.push({ label: `${phase}/${w}/field`, mode: p.mode, hex: field });
      out.push({ label: `${phase}/${w}/ground`, mode: p.mode, hex: tint(p.ground) });
      out.push({
        label: `${phase}/${w}/glow`,
        mode: p.mode,
        hex: mixHex(field, tint(p.glow), p.glowOpacity),
      });
    }
  }
  return out;
}

const onSurface = tokens.contrastPairs.filter((c) => ['canvas', 'card', 'sheet'].includes(c.bg));

for (const [name, layer] of [['glass', tokens.sky.glass], ['sheet', tokens.sky.sheet]]) {
  test(`text on ${name} passes over every sky`, () => {
    const failures = [];
    for (const sky of skyBackgrounds()) {
      const l = layer[sky.mode];
      const bg = composite(l.fill, l.alpha, sky.hex);
      for (const { fg, min } of onSurface) {
        const ratio = contrastRatio(tokens.semantic[fg][sky.mode], bg);
        if (ratio < min) failures.push(`${sky.label} ${fg}: ${ratio.toFixed(2)} < ${min}`);
      }
    }
    assert.deepEqual(failures, []);
  });
}

test('glass stays see-through', () => {
  assert.ok(tokens.sky.glass.light.alpha <= 0.65);
  assert.ok(tokens.sky.glass.dark.alpha <= 0.65);
});
