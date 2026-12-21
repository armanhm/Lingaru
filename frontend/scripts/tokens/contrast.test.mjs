import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, composite, luminance } from './contrast.mjs';
import { mixHex, skyColours } from './build.mjs';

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

// Exam mode colours are single-valued (the same in dark mode). A fg or bg is
// an exam token name or a #RRGGBB literal.
const examHex = (ref) => (ref.startsWith('#') ? ref : tokens.exam[ref]?.value);

test('has exam contrast pairs', () => {
  assert.ok(tokens.examContrastPairs.length >= 10);
});

for (const { fg, bg, min } of tokens.examContrastPairs) {
  test(`exam: ${fg} on ${bg} >= ${min}`, () => {
    const [a, b] = [examHex(fg), examHex(bg)];
    assert.ok(a && b, `unknown exam ref in ${fg}/${bg}`);
    const ratio = contrastRatio(a, b);
    assert.ok(ratio >= min, `${fg}/${bg} is ${ratio.toFixed(2)}, needs ${min}`);
  });
}

test('composite blends per channel', () => {
  assert.equal(composite('#FFFFFF', 0.5, '#000000'), '#808080');
  assert.equal(composite('#123456', 1, '#FFFFFF'), '#123456');
});

// Every sky background as shipped: field, ground and the glow as drawn
// (the glow colour at its opacity over the field).
function skyBackgrounds() {
  return skyColours(tokens).flatMap((c) => [
    { label: `${c.phase}/${c.weather}/field`, mode: c.mode, hex: c.field },
    { label: `${c.phase}/${c.weather}/ground`, mode: c.mode, hex: c.ground },
    {
      label: `${c.phase}/${c.weather}/glow`,
      mode: c.mode,
      hex: mixHex(c.field, c.glow, c.glowOpacity),
    },
  ]);
}

test('the sky gate covers 90 backgrounds, with night dark and the rest light', () => {
  assert.equal(skyBackgrounds().length, 90);
  for (const c of skyColours(tokens)) {
    assert.equal(c.mode, c.phase === 'night' ? 'dark' : 'light');
  }
  const night = skyBackgrounds().filter((b) => b.label.startsWith('night/'));
  for (const b of night.filter((x) => x.label.endsWith('/field'))) {
    assert.ok(luminance(b.hex) < 0.12, `${b.label} ${b.hex} is not dark`);
  }
});

const onSurface = tokens.contrastPairs.filter((c) => ['canvas', 'card', 'sheet'].includes(c.bg));

for (const [name, layer] of [['glass', tokens.sky.glass], ['sheet', tokens.sky.sheet]]) {
  test(`text on ${name} passes over every sky`, () => {
    assert.ok(onSurface.length > 0);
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

// "Mostly right" (ExerciseFeedback's `mostly`, the games' end lists) is the
// warning colour (text-warn) on the exercise card's glass: it stays in the
// pairs the glass gate above checks over every sky, at 4.5:1 or more.
test('the mostly-right amber (warn) is gated on glass over every sky', () => {
  const warn = onSurface.filter((p) => p.fg === 'warn' && p.bg === 'card');
  assert.equal(warn.length, 1);
  assert.ok(warn[0].min >= 4.5);
});

// Ruling 16: text placed straight on the sky (no glass, no sheet: Today's
// date, greeting line, weather line, review line and report link) uses only
// the roles in skyTextPairs, and each passes over every phase and weather,
// the glow included.
test('has the on-sky text roles: fg and the sky link', () => {
  const roles = tokens.skyTextPairs.map((p) => p.fg);
  assert.ok(roles.includes('fg'));
  assert.ok(roles.includes('link-sky'));
  for (const { min } of tokens.skyTextPairs) assert.ok(min >= 4.5);
});

test('text straight on the sky passes over every sky', () => {
  const failures = [];
  for (const sky of skyBackgrounds()) {
    for (const { fg, min } of tokens.skyTextPairs) {
      const ratio = contrastRatio(tokens.semantic[fg][sky.mode], sky.hex);
      if (ratio < min) failures.push(`${sky.label} ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

// The learner's chat bubble (patterns/chat/Bubble.jsx): the accent tint laid
// straight over the sky, clearly tinted, with fg on it over every phase and
// weather. A correction inside it sits on a sheet-filled inset (Correction),
// so err, ok and fg-2 are gated on the sheet laid over the bubble. Where the
// fill turns solid (no blur, reduced transparency), the tint lies on the card.
test('the learner bubble is clearly tinted with the accent', () => {
  for (const mode of ['light', 'dark']) assert.ok(tokens.sky.bubble[mode].alpha >= 0.5, mode);
});

test("text on the learner's bubble passes over every sky", () => {
  assert.ok(tokens.bubbleTextPairs.some((p) => p.fg === 'fg'));
  const sheetPairs = tokens.contrastPairs.filter((c) => c.bg === 'sheet');
  const failures = [];
  for (const sky of skyBackgrounds()) {
    const b = tokens.sky.bubble[sky.mode];
    const bubble = composite(b.fill, b.alpha, sky.hex);
    for (const { fg, min } of tokens.bubbleTextPairs) {
      const ratio = contrastRatio(tokens.semantic[fg][sky.mode], bubble);
      if (ratio < min) failures.push(`${sky.label} ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
    const s = tokens.sky.sheet[sky.mode];
    const inset = composite(s.fill, s.alpha, bubble);
    for (const { fg, min } of sheetPairs) {
      const ratio = contrastRatio(tokens.semantic[fg][sky.mode], inset);
      if (ratio < min) failures.push(`${sky.label} inset ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  for (const mode of ['light', 'dark']) {
    const b = tokens.sky.bubble[mode];
    const solid = composite(b.fill, b.alpha, tokens.semantic.card[mode]);
    for (const { fg, min } of tokens.bubbleTextPairs) {
      const ratio = contrastRatio(tokens.semantic[fg][mode], solid);
      if (ratio < min) failures.push(`${mode} solid ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('glass stays see-through', () => {
  assert.ok(tokens.sky.glass.light.alpha <= 0.65);
  assert.ok(tokens.sky.glass.dark.alpha <= 0.65);
});

// The glass menu (shell/GlassMenu.jsx) takes sky.menu[mode], the mode being
// the one that picks the text colour on the sky (night dark, the rest light).
// Its labels (icon and words, the phone's short label included) are gated
// over every phase and weather: the place's label on the menu at both ends of
// its fill, the chosen label on the indicator at its faintest, the hovered
// label on the hover tint, and all of them on the solid fill used where blur
// is missing or transparency is reduced. The night dot is a mark, 3:1.
const AA = 4.5;

test('the menu has a clear lens by day and a smoked dock by night', () => {
  const { light, dark } = tokens.sky.menu;
  // The lens stays clearer than the panels' glass, and clearest at its foot.
  const panel = tokens.sky.glass.light.alpha;
  assert.ok(light.alphaTop < panel && light.alphaBottom < light.alphaTop, 'liquid glass stays clear');
  assert.ok(dark.alphaTop >= 0.6 && dark.alphaBottom >= 0.6, 'the dock is smoked');
  assert.equal(light.dot, null);
  assert.match(dark.dot, /^#[0-9A-F]{6}$/);
});

test('menu labels pass over every sky, in both looks', () => {
  const failures = [];
  const check = (label, fg, bg, min = AA) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) failures.push(`${label}: ${ratio.toFixed(2)} < ${min}`);
  };
  for (const sky of skyBackgrounds()) {
    const m = tokens.sky.menu[sky.mode];
    for (const [end, alpha] of [['top', m.alphaTop], ['bottom', m.alphaBottom]]) {
      const bar = composite(m.fill, alpha, sky.hex);
      check(`${sky.label} ${end} label`, m.label, bar);
      check(`${sky.label} ${end} hovered`, m.labelOn, composite(m.hover.fill, m.hover.alpha, bar));
      const pill = composite(m.indicator.fill, m.indicator.alphaEdge, bar);
      check(`${sky.label} ${end} chosen`, m.labelOn, pill);
      if (m.dot) check(`${sky.label} ${end} dot`, m.dot, pill, 3);
    }
  }
  for (const mode of ['light', 'dark']) {
    const m = tokens.sky.menu[mode];
    check(`${mode} solid label`, m.label, m.solid);
    check(`${mode} solid hovered`, m.labelOn, composite(m.hover.fill, m.hover.alpha, m.solid));
    check(`${mode} solid chosen`, m.labelOn, composite(m.indicator.fill, m.indicator.alphaEdge, m.solid));
  }
  assert.deepEqual(failures, []);
});

// The news front page's paper (--newsprint in src/index.css) is a fixed
// colour outside the tokens, by day (:root) and by night (.dark): the text
// roles drawn on it hold AA on both.
test('text on the newsprint passes by day and by night', () => {
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const paper = (selector) => {
    const found = new RegExp(`${selector}\\s*\\{[^}]*--newsprint:\\s*(#[0-9A-Fa-f]{6})`).exec(css);
    assert.ok(found, `no --newsprint under ${selector}`);
    return found[1];
  };
  const failures = [];
  for (const [mode, bg] of [['light', paper(':root')], ['dark', paper('\\.dark')]]) {
    for (const fg of ['fg', 'fg-2', 'fg-3', 'err', 'pen']) {
      const ratio = contrastRatio(tokens.semantic[fg][mode], bg);
      if (ratio < AA) failures.push(`${mode} ${fg} on ${bg}: ${ratio.toFixed(2)} < ${AA}`);
    }
  }
  assert.deepEqual(failures, []);
});

// The word games' letter circles and blanks (components/games/styles.js,
// GAME_EDGE): the ink at a light and a dark alpha, against the card's glass
// over every sky, keeps 3:1 (WCAG 1.4.11, a control's edge). The alphas are
// read from that file, so the class and the gate cannot drift apart.
test('the word games\' letter edge keeps 3:1 on glass over every sky', () => {
  const source = readFileSync(new URL('../../src/components/games/styles.js', import.meta.url), 'utf8');
  const m = source.match(/border-fg\/(\d+) dark:border-fg\/(\d+)/);
  assert.ok(m, 'GAME_EDGE not found');
  const alpha = { light: Number(m[1]) / 100, dark: Number(m[2]) / 100 };
  const failures = [];
  for (const sky of skyBackgrounds()) {
    const glass = tokens.sky.glass[sky.mode];
    const card = composite(glass.fill, glass.alpha, sky.hex);
    const edge = composite(tokens.semantic.fg[sky.mode], alpha[sky.mode], card);
    const ratio = contrastRatio(edge, card);
    if (ratio < 3) failures.push(`${sky.label}: ${ratio.toFixed(2)} < 3`);
  }
  assert.deepEqual(failures, []);
});
