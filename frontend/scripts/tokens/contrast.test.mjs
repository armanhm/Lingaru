import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, composite, luminance } from './contrast.mjs';
import { mixHex, sceneColours, skyColours, themeColours, lookOf } from './build.mjs';

const tokens = JSON.parse(
  readFileSync(new URL('../../src/design/tokens.json', import.meta.url), 'utf8'),
);
// The painted pictures, measured by scripts/scenes/paint.mjs.
const pictures = JSON.parse(
  readFileSync(new URL('../../src/design/scenes.data.json', import.meta.url), 'utf8'),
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

// Every set of colours the app can wear: the two modes the living sky switches
// between, and each theme and each painted scene by day and by night, which is
// one of the two with colours of its own.
const LOOKS = [
  { name: 'light', ...lookOf(tokens, 'light') },
  { name: 'dark', ...lookOf(tokens, 'dark') },
  ...themeColours(tokens).map(({ theme }) => ({ name: theme, ...lookOf(tokens, theme) })),
  ...sceneColours(tokens).map(({ id }) => ({ name: id, ...lookOf(tokens, id) })),
];

test('the gates cover the seven themes and every painted scene, by day and by night', () => {
  assert.deepEqual(
    LOOKS.map((l) => `${l.name} ${l.mode}`),
    [
      'light light', 'dark dark',
      'afternoon light', 'garden light', 'lilac light', 'mist light',
      'charcoal dark', 'black dark', 'forest dark',
      ...Object.keys(pictures).flatMap((id) => [`${id}-day light`, `${id}-night dark`]),
    ],
  );
});

for (const look of LOOKS) {
  for (const { fg, bg, min } of tokens.contrastPairs) {
    test(`${look.name}: ${fg} on ${bg} >= ${min}`, () => {
      const ratio = contrastRatio(look.semantic[fg], look.semantic[bg]);
      assert.ok(ratio >= min, `${fg}/${bg} ${look.name} is ${ratio.toFixed(2)}, needs ${min}`);
    });
  }
}

// Ramp steps that existing pages pair through explicit classes (light and
// dark both read the same ramps). A ref is `<ramp>-<step>` or a #RRGGBB literal.
const rampHex = (ref, ramps = tokens.ramps) => {
  if (ref.startsWith('#')) return ref;
  const cut = ref.lastIndexOf('-');
  return ramps[ref.slice(0, cut)]?.[ref.slice(cut + 1)];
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

test('the ramp pairs pass in every theme', () => {
  const failures = [];
  for (const { name, ramps } of LOOKS) {
    for (const { fg, bg, min } of tokens.rampContrastPairs) {
      const ratio = contrastRatio(rampHex(fg, ramps), rampHex(bg, ramps));
      if (ratio < min) failures.push(`${name} ${fg}/${bg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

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

// Every background as shipped, each with the look that lies on it: the living
// sky's phases and weathers, then the themes, then the painted scenes. For each
// the field, the ground and the glow as drawn (the glow colour at its opacity
// over the field); for a scene also every measured spot of its pictures: the
// wide one, the tall one and the soft one, which is drawn before the picture has
// loaded and in exercises.
const spotsOf = (id, time) => {
  const { softSpots, wide, tall } = pictures[id][time];
  return Object.entries({ soft: softSpots, wide: wide.spots, tall: tall.spots })
    .flatMap(([picture, spots]) => spots.map(({ name, hex }) => ({ label: `${picture}/${name}`, hex })));
};
function skyBackgrounds() {
  const three = (label, c, look) => [
    { label: `${label}/field`, look, hex: c.field },
    { label: `${label}/ground`, look, hex: c.ground },
    { label: `${label}/glow`, look, hex: mixHex(c.field, c.glow, c.glowOpacity) },
  ];
  return [
    ...skyColours(tokens).flatMap((c) => three(`${c.phase}/${c.weather}`, c, lookOf(tokens, c.mode))),
    ...themeColours(tokens).flatMap((c) => three(c.theme, c, lookOf(tokens, c.theme))),
    ...sceneColours(tokens).flatMap((c) => {
      const look = lookOf(tokens, c.id);
      return [
        ...three(c.id, c, look),
        ...spotsOf(c.scene, c.time).map(({ label, hex }) => ({ label: `${c.id}/${label}`, look, hex })),
      ];
    }),
  ];
}

test('the sky gate covers every phase and weather, every theme and every spot of every picture, with night dark and the rest light', () => {
  const { phases, weather, themes } = tokens.sky;
  const skies = Object.keys(phases).length * (1 + Object.keys(weather).length) + Object.keys(themes).length;
  const painted = Object.values(pictures).flatMap((scene) => Object.values(scene));
  const spots = painted.flatMap((p) => [...p.softSpots, ...p.wide.spots, ...p.tall.spots]);
  assert.ok(painted.length > 0 && spots.length >= painted.length * 3);
  const all = skyBackgrounds();
  assert.equal(all.length, 3 * (skies + painted.length) + spots.length);
  assert.equal(new Set(all.map((b) => b.label)).size, all.length);
  for (const c of skyColours(tokens)) {
    assert.equal(c.mode, c.phase === 'night' ? 'dark' : 'light');
  }
  for (const b of skyBackgrounds().filter((x) => x.label.endsWith('/field'))) {
    const dark = luminance(b.hex) < 0.12;
    assert.equal(dark, b.look.mode === 'dark', `${b.label} ${b.hex}`);
  }
});

const onSurface = tokens.contrastPairs.filter((c) => ['canvas', 'card', 'sheet'].includes(c.bg));

for (const name of ['glass', 'sheet']) {
  test(`text on ${name} passes over every sky`, () => {
    assert.ok(onSurface.length > 0);
    const failures = [];
    for (const sky of skyBackgrounds()) {
      const l = sky.look[name];
      const bg = composite(l.fill, l.alpha, sky.hex);
      for (const { fg, min } of onSurface) {
        const ratio = contrastRatio(sky.look.semantic[fg], bg);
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
      const ratio = contrastRatio(sky.look.semantic[fg], sky.hex);
      if (ratio < min) failures.push(`${sky.label} ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

// The accent straight on the sky is a mark, 3:1: the line and the marks of the
// first page's path (index.css, .path-solid, .path-now) and the focus ring of
// the links there.
test('the accent as a mark passes straight on every sky and every picture', () => {
  const failures = [];
  for (const sky of skyBackgrounds()) {
    const ratio = contrastRatio(sky.look.semantic.accent, sky.hex);
    if (ratio < 3) failures.push(`${sky.label}: ${ratio.toFixed(2)} < 3`);
  }
  assert.deepEqual(failures, []);
});

// A primary button (bg-accent) turns accent-strong under the pointer: the step
// must be seen, in every look about as clearly as on the living sky.
test('accent-strong is a visible step from the accent in every look', () => {
  const failures = [];
  for (const { name, semantic } of LOOKS) {
    const step = contrastRatio(semantic.accent, semantic['accent-strong']);
    if (step < 1.25) failures.push(`${name}: ${step.toFixed(2)} < 1.25`);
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
    const b = sky.look.bubble;
    const bubble = composite(b.fill, b.alpha, sky.hex);
    for (const { fg, min } of tokens.bubbleTextPairs) {
      const ratio = contrastRatio(sky.look.semantic[fg], bubble);
      if (ratio < min) failures.push(`${sky.label} ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
    const s = sky.look.sheet;
    const inset = composite(s.fill, s.alpha, bubble);
    for (const { fg, min } of sheetPairs) {
      const ratio = contrastRatio(sky.look.semantic[fg], inset);
      if (ratio < min) failures.push(`${sky.label} inset ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  for (const { name, semantic, bubble: b } of LOOKS) {
    const solid = composite(b.fill, b.alpha, semantic.card);
    for (const { fg, min } of tokens.bubbleTextPairs) {
      const ratio = contrastRatio(semantic[fg], solid);
      if (ratio < min) failures.push(`${name} solid ${fg}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('glass stays see-through in every look', () => {
  for (const { name, glass } of LOOKS) assert.ok(glass.alpha <= 0.65, `${name}: ${glass.alpha}`);
});

// A picture has more in it than a sky of one colour, so what one reads on it is
// a little more solid.
test('glass and sheets are more solid on a picture than on the sky, sheets the most', () => {
  for (const { id, mode } of sceneColours(tokens)) {
    const { glass, sheet } = lookOf(tokens, id);
    assert.ok(glass.alpha > tokens.sky.glass[mode].alpha, `${id} glass`);
    assert.ok(sheet.alpha > tokens.sky.sheet[mode].alpha, `${id} sheet`);
    assert.ok(sheet.alpha > glass.alpha, id);
  }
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
    const m = sky.look.menu;
    for (const [end, alpha] of [['top', m.alphaTop], ['bottom', m.alphaBottom]]) {
      const bar = composite(m.fill, alpha, sky.hex);
      check(`${sky.label} ${end} label`, m.label, bar);
      check(`${sky.label} ${end} hovered`, m.labelOn, composite(m.hover.fill, m.hover.alpha, bar));
      const pill = composite(m.indicator.fill, m.indicator.alphaEdge, bar);
      check(`${sky.label} ${end} chosen`, m.labelOn, pill);
      if (m.dot) check(`${sky.label} ${end} dot`, m.dot, pill, 3);
    }
  }
  for (const { name, menu: m } of LOOKS) {
    check(`${name} solid label`, m.label, m.solid);
    check(`${name} solid hovered`, m.labelOn, composite(m.hover.fill, m.hover.alpha, m.solid));
    check(`${name} solid chosen`, m.labelOn, composite(m.indicator.fill, m.indicator.alphaEdge, m.solid));
  }
  assert.deepEqual(failures, []);
});

// The two ends of the clear glass (sky.menu.*.clear).
const clearEnds = (m) => [['top', m.clear.alphaTop], ['bottom', m.clear.alphaBottom]];

// The fill of a chosen page in a list on glass, --item-chosen (src/index.css by
// day and by night, the dark themes' own in tokens.json).
function chosenPageFill(look) {
  const source = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const inCss = (selector) => new RegExp(`${selector}\\s*\\{[^}]*--item-chosen:\\s*([^;]+);`).exec(source)?.[1];
  assert.equal(inCss(':root'), 'var(--sheet-fill)');
  const value = look.extras['item-chosen'] ?? (look.mode === 'dark' ? inCss('\\.dark') : null);
  if (!value) return look.sheet;
  const [r, g, b, alpha] = value.match(/[\d.]+/g).map(Number);
  return { fill: `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`, alpha };
}

// The pages of a place on the glass `bar` (shell/SidePanel.jsx). The page one is
// on has the chosen fill with the chosen label on it; every page has its icon in
// the accent, a mark, 3:1, on a tile in the hover tint: at rest and under the
// pointer (tint on tint). The chosen page's tile has no tint.
function onPageRows(failures, label, look, bar) {
  const { menu: m, semantic } = look;
  const check = (what, fg, bg, min) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) failures.push(`${label} ${what}: ${ratio.toFixed(2)} < ${min}`);
  };
  const tint = (bg) => composite(m.hover.fill, m.hover.alpha, bg);
  const c = chosenPageFill(look);
  const chosen = composite(c.fill, c.alpha, bar);
  check('chosen page', m.labelOn, chosen, AA);
  check('icon', semantic.accent, bar, 3);
  check('icon hovered', semantic.accent, tint(bar), 3);
  check('icon chosen', semantic.accent, chosen, 3);
  check('icon on its tile, hovered', semantic.accent, tint(tint(bar)), 3);
}

// The news front page's paper (--newsprint in src/index.css) is a fixed
// colour outside the tokens, by day (:root) and by night (.dark): the text
// roles drawn on it hold AA on both.
test('text on the newsprint passes by day, by night and in every theme', () => {
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const paper = (selector) => {
    const found = new RegExp(`${selector}\\s*\\{[^}]*--newsprint:\\s*(#[0-9A-Fa-f]{6})`).exec(css);
    assert.ok(found, `no --newsprint under ${selector}`);
    return found[1];
  };
  const papers = { light: paper(':root'), dark: paper('\\.dark') };
  const failures = [];
  for (const { name, mode, semantic, extras } of LOOKS) {
    const bg = extras.newsprint ?? papers[mode];
    for (const fg of ['fg', 'fg-2', 'fg-3', 'err', 'pen']) {
      const ratio = contrastRatio(semantic[fg], bg);
      if (ratio < AA) failures.push(`${name} ${fg} on ${bg}: ${ratio.toFixed(2)} < ${AA}`);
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
    const { glass } = sky.look;
    const card = composite(glass.fill, glass.alpha, sky.hex);
    const edge = composite(sky.look.semantic.fg, alpha[sky.look.mode], card);
    const ratio = contrastRatio(edge, card);
    if (ratio < 3) failures.push(`${sky.label}: ${ratio.toFixed(2)} < 3`);
  }
  assert.deepEqual(failures, []);
});

// The first page's path (index.css, .path-level-open, .path-mark-open): the
// level's letters on an open mark, and the mark's blue edge around it.
test('the open marks of the path are readable in every look', () => {
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const open = [...css.matchAll(/--draw-open:\s*(#[0-9A-Fa-f]{6})/g)].map((m) => m[1]);
  assert.equal(open.length, 2);
  const failures = [];
  for (const { name, mode, semantic, extras } of LOOKS) {
    const bg = extras['draw-open'] ?? open[mode === 'dark' ? 1 : 0];
    if (contrastRatio(semantic.fg, bg) < AA) failures.push(`${name} letters`);
    if (contrastRatio(semantic.accent, bg) < 3) failures.push(`${name} edge`);
  }
  assert.deepEqual(failures, []);
});

// The fills that are not in the tokens for every look: index.css has the one of
// the light looks (the sheet's) and the night's; a dark theme brings its own.
const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
const [, nightChosen] = css.match(/\n\.dark \{\n {2}--item-chosen: ([^;]+);/) ?? [];
const rgba = (value) => {
  const [, r, g, b, alpha] = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  return { hex: `#${[r, g, b].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`, alpha: Number(alpha) };
};
// What lies under a piece on a sky: a panel's glass, a button on the bare sky
// and a button on a panel (glass-control is 65 % of the glass).
const under = ({ hex, look: { glass } }) => {
  const panel = composite(glass.fill, glass.alpha, hex);
  const control = (bg) => composite(glass.fill, glass.alpha * 0.65, bg);
  return { panel, control: control(hex), tile: control(panel) };
};
const darkSkies = () => skyBackgrounds().filter((sky) => sky.look.mode === 'dark');
// How many skies (field, ground, glow) the themes with a fill of their own have:
// each dark theme brings one.
const ownExtra = (name) => {
  const themes = Object.values(tokens.sky.themes).filter((theme) => theme.mode === 'dark');
  for (const { extras } of themes) assert.ok(extras[name], name);
  return 3 * themes.length;
};

// The chosen item of a list on glass and the chosen tile of a quiz
// (--item-chosen): the sheet's fill in the light looks. In the dark ones the
// sheet has nearly the colour of the glass, so each has a light tint: text and
// the accent pass on it, and it can be told from the glass and from the tiles
// beside it.
test('a chosen item is readable and visible in every dark look', () => {
  const failures = [];
  assert.equal(css.match(/\n:root \{\n {2}--item-chosen: ([^;]+);/)?.[1], 'var(--sheet-fill)');
  assert.ok(nightChosen, 'the night has a tint of its own');
  assert.equal(darkSkies().filter((sky) => sky.look.extras['item-chosen']).length, ownExtra('item-chosen'));
  for (const sky of darkSkies()) {
    const { hex, alpha } = rgba(sky.look.extras['item-chosen'] ?? nightChosen);
    const { panel, tile } = under(sky);
    const item = composite(hex, alpha, panel);
    for (const role of ['fg', 'accent']) {
      if (contrastRatio(sky.look.semantic[role], item) < AA) failures.push(`${sky.label} ${role}`);
    }
    if (contrastRatio(item, panel) < 1.15) failures.push(`${sky.label} item on glass`);
    if (contrastRatio(item, tile) < 1.15) failures.push(`${sky.label} item beside a tile`);
  }
  assert.deepEqual(failures, []);
});

// A button under the pointer (--control-hover): the sheet's fill, gated above
// as a sheet. A dark theme's sheet has the colour of its glass, so it brings a
// lighter fill, nearly opaque because some buttons lie on the bare sky. Every
// text a surface may carry passes on it, and it can be told from the button.
test('a hovered button is readable and visible in the dark themes', () => {
  const failures = [];
  assert.match(css, /\n:root \{[^}]*\n {2}--control-hover: var\(--sheet-fill\);/);
  const own = skyBackgrounds().filter((sky) => sky.look.extras['control-hover']);
  assert.equal(own.length, ownExtra('control-hover'));
  for (const sky of own) {
    const { hex, alpha } = rgba(sky.look.extras['control-hover']);
    const { panel, control, tile } = under(sky);
    for (const [where, bg] of [['panel', panel], ['control', control], ['tile', tile]]) {
      // A panel as a whole, the bare button, the button on a panel.
      const hover = composite(hex, alpha, where === 'control' ? sky.hex : panel);
      for (const { fg, min } of onSurface) {
        const ratio = contrastRatio(sky.look.semantic[fg], hover);
        if (ratio < min) failures.push(`${sky.label} ${fg} on ${where}: ${ratio.toFixed(2)} < ${min}`);
      }
      const seen = contrastRatio(hover, bg);
      if (seen < 1.1) failures.push(`${sky.label} ${where}: ${seen.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

// The left menu, the panel beside it and Clear glass. In the left menu the
// chosen place lies on a white light with its own label. The panel has the solid
// fill behind its glass, since a picture may lie under it: it is gated over pure
// black and pure white. Clear glass is a thinner fill for these two alone: their
// labels and accent icons are gated on it over every sky. The bars at the bottom
// and the top keep the frosted fill (gated above) and take only its blur.
test('the label on the white light passes in every look', () => {
  const failures = [];
  for (const { name, menu: m } of LOOKS) {
    const ratio = contrastRatio(m.chosenLight.label, m.chosenLight.fill);
    if (ratio < AA) failures.push(`${name}: ${ratio.toFixed(2)} < ${AA}`);
  }
  assert.deepEqual(failures, []);
});

// What may lie on the glass `bar` of the left menu and its panel: the labels,
// plain and hovered, and the accent icons.
function onMenuGlass(failures, label, look, bar) {
  const { menu: m, semantic } = look;
  const check = (what, fg, bg, min) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) failures.push(`${label} ${what}: ${ratio.toFixed(2)} < ${min}`);
  };
  const hovered = composite(m.hover.fill, m.hover.alpha, bar);
  check('label', m.label, bar, AA);
  check('labelOn', m.labelOn, bar, AA);
  check('hovered', m.labelOn, hovered, AA);
  check('icon', semantic.accent, bar, 3);
  check('icon hovered', semantic.accent, hovered, 3);
}

// So that the gates measure what is drawn: glass-menu draws --menu-fill, which
// Clear glass never touches (build.test.mjs), and only the left menu and its
// panel put their own in its place. Both fallbacks draw no fill at all.
test('clear glass reaches the fill of the left menu and its panel alone', () => {
  const rule = (selector) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf('\n}', css.indexOf(`\n${selector} {`)));
  assert.match(rule('@utility glass-menu'), /background-image: var\(--menu-fill\);/);
  for (const left of ['.side-menu', '.side-panel']) assert.match(rule(left), /--menu-fill: var\(--menu-fill-left\);/, left);
  assert.equal(css.match(/var\(--menu-fill-left\)/g).length, 2);
  const solid = css.match(/\.glass-menu \{\s*background-image: none;\s*background-color: var\(--menu-solid\);/g);
  assert.equal(solid?.length, 2);
});

test('clear glass passes over every sky on the left menu, in every look', () => {
  const failures = [];
  for (const sky of skyBackgrounds()) {
    const m = sky.look.menu;
    for (const [end, alpha] of clearEnds(m)) {
      const bar = composite(m.fill, alpha, sky.hex);
      onMenuGlass(failures, `${sky.label} ${end}`, sky.look, bar);
    }
  }
  assert.deepEqual(failures, []);
});

test('the panel beside the menu, its labels and its page rows, passes over pure black and pure white, frosted and clear, and on its solid fill', () => {
  const failures = [];
  for (const look of LOOKS) {
    const m = look.menu;
    onMenuGlass(failures, `${look.name} solid`, look, m.solid);
    onPageRows(failures, `${look.name} solid`, look, m.solid);
    for (const picture of ['#000000', '#FFFFFF']) {
      const backing = composite(m.solid, m.panelBacking, picture);
      onMenuGlass(failures, `${look.name} ${picture} backing`, look, backing);
      onPageRows(failures, `${look.name} ${picture} backing`, look, backing);
      for (const [end, alpha] of [['top', m.alphaTop], ['bottom', m.alphaBottom], ...clearEnds(m)]) {
        const glass = composite(m.fill, alpha, backing);
        onMenuGlass(failures, `${look.name} ${picture} ${end} ${alpha}`, look, glass);
        onPageRows(failures, `${look.name} ${picture} ${end} ${alpha}`, look, glass);
      }
    }
  }
  assert.deepEqual(failures, []);
});

// While a panel is open a layer over the page (--page-behind in src/index.css)
// tints every sky, and the menu's glass lies on the tinted one.
test('the left menu passes over every sky with the layer of an open panel on it, frosted and clear', () => {
  const failures = [];
  const layer = (selector) => {
    const found = css.match(new RegExp(`\\n${selector} \\{\\n {2}--page-behind: ([^;]+);`));
    assert.ok(found, `no --page-behind under ${selector}`);
    return rgba(found[1]);
  };
  const layers = { light: layer(':root'), dark: layer('\\.dark') };
  for (const sky of skyBackgrounds()) {
    const m = sky.look.menu;
    const { hex, alpha: tint } = layers[sky.look.mode];
    const behind = composite(hex, tint, sky.hex);
    for (const [end, alpha] of [['top', m.alphaTop], ['bottom', m.alphaBottom], ...clearEnds(m)]) {
      onMenuGlass(failures, `${sky.label} ${end} ${alpha}`, sky.look, composite(m.fill, alpha, behind));
    }
  }
  assert.deepEqual(failures, []);
});

test('clear glass is clearer than the frosted one', () => {
  for (const mode of ['light', 'dark']) {
    const m = tokens.sky.menu[mode];
    assert.ok(m.clear.alphaTop < m.alphaTop && m.clear.alphaBottom < m.alphaBottom, mode);
    assert.ok(parseInt(m.clear.blur, 10) < parseInt(m.blur, 10), mode);
  }
});

// The bars over the page. The menu at the bottom and at the top, and the two
// pills beside it (the wordmark, the search button), lie over whatever scrolls
// by: a dark picture, the main button, a white card. Under their fill each has a
// limit (sky.menu.*.limit and sky.glass.*.limit; .bar-limit in index.css): by day
// nothing that shines through is darker than it, by night nothing is lighter,
// channel by channel. What a bar draws is, from the back: the page, blurred and
// with stronger colours; the limit; the fill; the labels.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb) =>
  `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
// saturate() as the filter does it.
const saturated = (hex, amount) => {
  const rgb = channels(hex);
  const grey = 0.213 * rgb[0] + 0.715 * rgb[1] + 0.072 * rgb[2];
  return hexOf(rgb.map((v) => grey + (v - grey) * amount));
};
const limited = (hex, limit, mode) => {
  if (!limit) return hex;
  const pick = mode === 'dark' ? Math.min : Math.max;
  const stop = channels(limit);
  return hexOf(channels(hex).map((v, i) => pick(v, stop[i])));
};
// How much the glass of the pills strengthens the colour behind it: the menu's
// amount where a scene names one, else the 160% of glass-control.
const pillSaturate = (look) => (look.menu.saturate === tokens.sky.menu[look.mode].saturate ? 1.6 : parseInt(look.menu.saturate, 10) / 100);

// Black, white, the fills of the app with the most colour, the skies of the dark
// themes (their swatches in Settings), every spot of every picture, and the
// corners and the middles of the whole colour cube.
const CUBE = [0, 128, 255].flatMap((r) => [0, 128, 255].flatMap((g) => [0, 128, 255].map((b) => hexOf([r, g, b]))));
const underBars = (look) => [
  ...CUBE.map((hex) => [hex, hex]),
  ...['accent', 'accent-strong', 'fg', 'ok', 'err', 'warn', 'pen', 'card'].map((name) => [name, look.semantic[name]]),
  ...themeColours(tokens).map((c) => [`the ${c.theme} swatch`, c.field]),
  ...sceneColours(tokens).flatMap((c) => spotsOf(c.scene, c.time).map(({ label, hex }) => [`${c.id} ${label}`, hex])),
];

// The lowest contrast of each piece of a bar over all of that, as "what over what".
function lowestOnBars(look) {
  const lowest = {};
  const note = (what, over, fg, bg) => {
    const ratio = contrastRatio(fg, bg);
    if (!(ratio >= lowest[what]?.ratio)) lowest[what] = { ratio, over };
  };
  const { menu: m, glass, semantic, mode } = look;
  for (const [over, hex] of underBars(look)) {
    const behindMenu = limited(saturated(hex, parseInt(m.saturate, 10) / 100), m.limit, mode);
    for (const alpha of [m.alphaTop, m.alphaBottom]) {
      const bar = composite(m.fill, alpha, behindMenu);
      const light = composite(m.indicator.fill, m.indicator.alphaEdge, bar);
      note('label', over, m.label, bar);
      note('hovered', over, m.labelOn, composite(m.hover.fill, m.hover.alpha, bar));
      note('chosen', over, m.labelOn, light);
      if (m.dot) note('dot', over, m.dot, light);
    }
    // glass-control is 65 % of the glass; the language beside the wordmark is
    // a second one on it.
    const onPill = (bg) => composite(glass.fill, glass.alpha * 0.65, bg);
    const pill = onPill(limited(saturated(hex, pillSaturate(look)), glass.limit, mode));
    note('pill', over, semantic.fg, pill);
    note('pill language', over, semantic['fg-2'], onPill(pill));
  }
  return lowest;
}

test('every label of the bars passes over whatever scrolls under them, in every look', () => {
  const failures = [];
  for (const look of LOOKS) {
    for (const [what, { ratio, over }] of Object.entries(lowestOnBars(look))) {
      const min = what === 'dot' ? 3 : AA;
      if (ratio < min) failures.push(`${look.name} ${what} over ${over}: ${ratio.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

// The glass is there for the background to shine through. How far the limit of the
// menu moves a background, on average over the three channels, as drawn under the
// thinner end of the fill; and whether the pills' limit moves it at all.
const movedByLimit = (look, hex) => {
  const { menu: m, glass, mode } = look;
  const behind = saturated(hex, parseInt(m.saturate, 10) / 100);
  const drawn = (bg) => channels(composite(m.fill, m.alphaBottom, bg));
  const [before, after] = [drawn(behind), drawn(limited(behind, m.limit, mode))];
  const behindPill = saturated(hex, pillSaturate(look));
  return {
    menu: before.reduce((sum, v, i) => sum + Math.abs(v - after[i]), 0) / 3,
    pill: limited(behindPill, glass.limit, mode) !== behindPill,
  };
};

test('the limit of the bars leaves the skies as they are: only the glow of a clear dawn loses a trace', () => {
  const moved = {};
  const pictured = new Set(sceneColours(tokens).map((c) => c.id));
  const skies = skyBackgrounds().filter(({ label }) => !pictured.has(label.split('/')[0]));
  assert.equal(skies.length, 3 * (skyColours(tokens).length + themeColours(tokens).length));
  for (const { label, hex, look } of skies) {
    const { menu, pill } = movedByLimit(look, hex);
    if (menu > 0) moved[label] = menu;
    assert.ok(!pill, `pill over ${label}`);
  }
  assert.deepEqual(Object.keys(moved), ['dawn/clear/glow']);
  assert.ok(moved['dawn/clear/glow'] <= 4, `${moved['dawn/clear/glow']}`);
});

// On a picture it may touch a strong colour, but never by much: the grass, the
// blossoms and the water keep their colour behind the glass.
test('the limit of the bars changes a picture little', () => {
  const failures = [];
  for (const c of sceneColours(tokens)) {
    for (const { label, hex } of spotsOf(c.scene, c.time)) {
      const { menu } = movedByLimit(lookOf(tokens, c.id), hex);
      if (menu > 12) failures.push(`${c.id} ${label}: ${menu.toFixed(1)}`);
    }
  }
  assert.deepEqual(failures, []);
});
