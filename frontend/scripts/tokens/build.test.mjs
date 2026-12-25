import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildCss, buildArtifactTokens, buildThemes, lookOf, mixHex, sceneColours, themeColours,
} from './build.mjs';

const tokens = JSON.parse(
  readFileSync(new URL('../../src/design/tokens.json', import.meta.url), 'utf8'),
);
const pictures = JSON.parse(
  readFileSync(new URL('../../src/design/scenes.data.json', import.meta.url), 'utf8'),
);
const css = buildCss(tokens, pictures);

test('emits ramp steps', () => {
  assert.ok(css.includes('--color-surface-50: #F6F3EC'));
});

test('emits aliases as var() references', () => {
  assert.ok(css.includes('--color-primary-600: var(--color-accent-600)'));
  assert.ok(css.includes('--color-ink-800: var(--color-surface-800)'));
});

test('emits dark overrides for semantic tokens', () => {
  const dark = css.slice(css.indexOf('.dark {'));
  assert.ok(dark.includes('--pp-canvas: #14161B'));
});

test('maps semantic utilities to custom properties', () => {
  assert.ok(css.includes('--color-canvas: var(--pp-canvas)'));
});

test('emits serif headings as @utility blocks, not theme variables', () => {
  const block = css.slice(css.indexOf('@utility text-h1 {'));
  const body = block.slice(0, block.indexOf('}'));
  assert.ok(body.includes('font-family: var(--font-editorial)'));
  assert.ok(body.includes('font-size: 2.125rem'));
  assert.ok(body.includes('font-weight: 600 !important'));
  assert.ok(css.includes('@utility text-display-xl {'));
  assert.ok(!css.includes('--text-h1:'));
});

test('keeps UI type as theme variables with companions', () => {
  assert.ok(css.includes('--text-body: 1rem'));
  assert.ok(css.includes('--text-h4--font-weight: 600'));
});

test('--font-display is the Onest stack', () => {
  assert.ok(css.includes("--font-display: 'Onest'"));
});

const PHASES = ['dawn', 'morning', 'day', 'evening', 'night'];
const WEATHERS = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'];

test('every phase x weather has field, glow and ground in the CSS', () => {
  for (const p of PHASES) {
    for (const w of WEATHERS) {
      const sel = `:root[data-sky-phase="${p}"][data-sky-weather="${w}"] {`;
      const at = css.indexOf(sel);
      assert.ok(at >= 0, `missing ${sel}`);
      const body = css.slice(at, css.indexOf('}', at));
      for (const v of ['--sky-field:', '--sky-glow:', '--sky-ground:', '--sky-glow-opacity:']) {
        assert.ok(body.includes(v), `${sel} lacks ${v}`);
      }
    }
  }
});

test('glass and sheet variables exist for light and dark', () => {
  const light = css.slice(css.indexOf(':root {'), css.indexOf('.dark {'));
  const dark = css.slice(css.indexOf('.dark {'));
  for (const block of [light, dark]) {
    for (const v of ['--glass-fill:', '--glass-edge:', '--glass-blur:', '--sheet-fill:', '--bubble-fill:', '--bubble-solid:']) {
      assert.ok(block.includes(v), `missing ${v}`);
    }
  }
  assert.ok(light.includes('--glass-fill: rgba(255, 255, 255'));
});

test('mixHex mixes linearly', () => {
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');
});

test('radius tokens reach the @theme block for Tailwind rounded utilities', () => {
  const theme = css.slice(0, css.indexOf('}'));
  for (const [k, r] of Object.entries(tokens.radius)) {
    assert.ok(theme.includes(`--radius-${k}: ${r.value};`), `missing --radius-${k}`);
  }
  assert.equal(tokens.radius.panel.value, '28px');
});

test('fonts are Onest and mono only', () => {
  const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const indexCss = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  for (const text of [css, index, indexCss]) {
    assert.ok(!text.includes('Instrument Serif'));
    assert.ok(!text.includes('Instrument+Serif'));
    assert.ok(!/'Inter'|family=Inter/.test(text));
  }
  assert.ok(index.includes('family=Onest:wght@400;500;600;700'));
});

test('emits no em-dashes', () => {
  assert.ok(!css.includes(String.fromCodePoint(0x2014)));
});

test('artifact tokens follow the design-system page format', () => {
  const art = buildArtifactTokens(tokens);
  assert.equal(art.version, 1);
  assert.deepEqual(art.color.themes.map((t) => t.id), ['light', 'dark']);
  const canvas = art.color.tokens.find((t) => t.name === 'canvas');
  assert.deepEqual(canvas.value, { light: '#F6F3EC', dark: '#14161B' });
  const names = [
    ...art.color.tokens,
    ...art.spacing.tokens,
    ...art.radius.tokens,
  ].map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.match(n, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
  for (const t of art.color.tokens) {
    assert.ok(t.usage && t.usage.length > 0, `${t.name} needs usage`);
    if (typeof t.value === 'string') assert.match(t.value, /^#[0-9A-Fa-f]{6}$/);
  }
  assert.equal(art.type.groups[0].styles[0].fontSize, '40px');
});

test('radii are emitted as one ordered scale', () => {
  const theme = css.slice(0, css.indexOf('}'));
  const px = (k) => parseInt(theme.match(new RegExp(`--radius-${k}: (\\d+)px;`))[1], 10);
  const scale = ['sm', 'md', 'lg', 'xl', '2xl', '3xl'].map(px);
  for (let i = 1; i < scale.length; i++) assert.ok(scale[i] >= scale[i - 1]);
  assert.deepEqual(scale, [8, 12, 16, 20, 24, 28]);
});

// The menu has two looks, switched by the same rule as the text on the sky:
// the light skies (dark text, :root) get the liquid glass, the dark sky
// (light text, .dark, the night) gets the smoked dock.
const MENU_VARS = [
  '--menu-fill:', '--menu-blur:', '--menu-saturate:', '--menu-limit:', '--menu-edge:', '--menu-shadow:',
  '--menu-rim:', '--menu-indicator:', '--menu-indicator-shadow:', '--menu-hover:',
  '--menu-label:', '--menu-label-on:', '--menu-label-shadow:', '--menu-dot:', '--menu-solid:',
];

test('the menu has both looks, keyed like the text on the sky', () => {
  const light = css.slice(css.indexOf(':root {'), css.indexOf('.dark {'));
  const dark = css.slice(css.indexOf('.dark {'), css.indexOf('}', css.indexOf('.dark {')));
  for (const block of [light, dark]) {
    for (const v of MENU_VARS) assert.ok(block.includes(v), `missing ${v}`);
  }
  assert.ok(light.includes(`--menu-label: ${tokens.sky.menu.light.label};`));
  assert.ok(dark.includes(`--menu-label: ${tokens.sky.menu.dark.label};`));
  // Liquid glass: a clear, faintly cool lens, lightly blurred and strongly
  // saturated, with a cool hairline that parts it from white, a rim that
  // catches light and no dot.
  assert.ok(light.includes('--menu-fill: linear-gradient(180deg, rgba(220, 232, 247, 0.42), rgba(220, 232, 247, 0.22));'));
  assert.ok(light.includes('--menu-shadow: 0 0 0 1px rgba(60, 90, 140, 0.14),'));
  assert.ok(light.includes('--menu-blur: 14px;'));
  assert.ok(light.includes('--menu-saturate: 220%;'));
  assert.ok(light.includes('--menu-rim: linear-gradient('));
  assert.ok(light.includes('--menu-dot: transparent;'));
  // Smoked dock: dark tinted glass, no rim, the chosen place with a dot.
  assert.ok(dark.includes('--menu-fill: linear-gradient(180deg, rgba(6, 10, 22, 0.72), rgba(6, 10, 22, 0.72));'));
  assert.ok(dark.includes('--menu-blur: 24px;'));
  assert.ok(dark.includes('--menu-saturate: 150%;'));
  assert.ok(dark.includes('--menu-rim: none;'));
  assert.ok(dark.includes('--menu-dot: #9DB0FF;'));
});

// What the bars let through stops at a limit: by day what is darker is lifted to
// it, by night what is lighter is lowered to it.
test('the limit of the bars lifts by day and lowers by night', () => {
  const light = css.slice(css.indexOf(':root {'), css.indexOf('.dark {'));
  const dark = css.slice(css.indexOf('.dark {'), css.indexOf('}', css.indexOf('.dark {')));
  for (const [block, mode, blend] of [[light, 'light', 'lighten'], [dark, 'dark', 'darken']]) {
    assert.ok(block.includes(`--bar-blend: ${blend};`), mode);
    assert.ok(block.includes(`--menu-limit: ${tokens.sky.menu[mode].limit};`), mode);
    assert.ok(block.includes(`--control-limit: ${tokens.sky.glass[mode].limit};`), mode);
  }
});

test('the menu look follows the text: dark labels where the text is dark', () => {
  // Same mode as the semantic fg, so the menu never disagrees with the page.
  for (const mode of ['light', 'dark']) {
    const fgLight = tokens.semantic.fg[mode] === tokens.semantic.fg.light;
    const labelDark = parseInt(tokens.sky.menu[mode].label.slice(1, 3), 16) < 0x80;
    assert.equal(labelDark, fgLight, mode);
  }
});

test('emits the exam colours once, as variables and Tailwind colours', () => {
  assert.ok(css.includes('--exam-frame: #E9ECEF;'));
  assert.ok(css.includes('--exam-ink-2: #4A525C;'));
  assert.ok(css.includes('--color-exam-pick: var(--exam-pick);'));
  const dark = css.slice(css.indexOf('.dark {'), css.indexOf('}', css.indexOf('.dark {')));
  assert.ok(!dark.includes('--exam-'));
});

test('lists the exam colours in the artifact tokens', () => {
  const names = buildArtifactTokens(tokens).color.tokens.map((t) => t.name);
  assert.ok(names.includes('exam-accent'));
});

// The themes a learner can choose beside the living sky (tokens.json
// sky.themes). A theme is a sky of one colour, whatever the hour and the
// weather, on one of the two modes; a dark one brings its own surfaces.
const themeBlock = (id) => {
  const at = css.indexOf(`:root[data-sky-phase="${id}"] {`);
  assert.ok(at >= 0, `no block for ${id}`);
  return css.slice(at, css.indexOf('}', at));
};

test('the seven themes have the colours of the design', () => {
  assert.deepEqual(
    themeColours(tokens).map((c) => [c.theme, c.mode, c.field, c.glow, c.glowOpacity, c.ground]),
    [
      ['afternoon', 'light', '#E2C4AB', '#F5E1C0', 0.7, '#F5EBE1'],
      ['garden', 'light', '#A9C2B3', '#E9EDD6', 0.7, '#E9F0EA'],
      ['lilac', 'light', '#BDB8D0', '#EEDFE6', 0.7, '#EEECF3'],
      ['mist', 'light', '#C2C6CA', '#F4F2EE', 0.7, '#F0F1F2'],
      ['charcoal', 'dark', '#1B1C1F', '#9A9DA4', 0.22, '#2A2B2F'],
      ['black', 'dark', '#050506', '#6C707A', 0.14, '#0E0F11'],
      ['forest', 'dark', '#10241D', '#A9CDB4', 0.22, '#1B372C'],
    ],
  );
  const glass = ['charcoal', 'black', 'forest'].map((id) => lookOf(tokens, id));
  assert.deepEqual(glass.map((l) => l.glass.fill), ['#121315', '#0E0F11', '#091812']);
  assert.deepEqual(glass.map((l) => l.sheet.fill), ['#121315', '#0E0F11', '#091812']);
  assert.deepEqual(glass.map((l) => l.menu.fill), ['#0A0B0C', '#000000', '#050F0B']);
});

test('each theme has one block, with no weather in it', () => {
  for (const c of themeColours(tokens)) {
    const block = themeBlock(c.theme);
    assert.ok(block.includes(`--sky-field: ${c.field};`));
    assert.ok(block.includes(`--sky-glow: ${c.glow};`));
    assert.ok(block.includes(`--sky-ground: ${c.ground};`));
    assert.ok(block.includes(`--sky-glow-opacity: ${c.glowOpacity};`));
    assert.ok(!css.includes(`data-sky-phase="${c.theme}"][data-sky-weather`));
  }
});

test('a light theme keeps the light surfaces: its block is the sky alone', () => {
  for (const c of themeColours(tokens).filter((x) => x.mode === 'light')) {
    assert.equal(themeBlock(c.theme).match(/--[a-z]/g).length, 4, c.theme);
    assert.deepEqual(lookOf(tokens, c.theme).semantic, lookOf(tokens, 'light').semantic);
  }
});

test("a dark theme keeps none of the night's blue surfaces, solid ones included", () => {
  const night = lookOf(tokens, 'dark');
  for (const c of themeColours(tokens).filter((x) => x.mode === 'dark')) {
    const block = themeBlock(c.theme);
    const look = lookOf(tokens, c.theme);
    for (const v of [
      '--glass-fill:', '--sheet-fill:', '--menu-fill:', '--menu-solid:', '--bubble-solid:',
      '--pp-canvas:', '--pp-card:', '--pp-sheet:', '--pp-line:', '--pp-line-soft:',
      '--color-surface-700:', '--color-surface-800:', '--color-surface-900:', '--color-surface-950:',
      '--newsprint:', '--newsprint-line:', '--draw-open:', '--item-chosen:', '--control-hover:',
    ]) {
      assert.ok(block.includes(v), `${c.theme} lacks ${v}`);
    }
    const surfaces = (l) => [
      l.glass.fill, l.sheet.fill, l.menu.fill, l.menu.solid,
      l.semantic.canvas, l.semantic.card, l.semantic.sheet,
    ];
    for (const hex of surfaces(night)) assert.ok(!surfaces(look).includes(hex), `${c.theme} keeps ${hex}`);
    // The bubble keeps the accent; its solid stand-in lies on the theme's own card.
    const { bubble } = look;
    assert.equal(bubble.fill, night.bubble.fill);
    assert.ok(block.includes(`--bubble-solid: ${mixHex(look.semantic.card, bubble.fill, bubble.alpha)};`));
    // One accent in every theme.
    for (const role of ['accent', 'accent-strong', 'link-sky', 'on-accent']) {
      assert.equal(look.semantic[role], night.semantic[role], role);
    }
  }
});

test('the list of themes is generated: the living sky, then light, then dark, then painted', async () => {
  const text = buildThemes(tokens);
  assert.equal(text, readFileSync(new URL('../../src/design/themes.js', import.meta.url), 'utf8'));
  const { THEMES } = await import('../../src/design/themes.js');
  assert.deepEqual(
    THEMES.map((t) => `${t.id} ${t.mode}`),
    [
      'sky null', 'day light', 'afternoon light', 'garden light', 'lilac light', 'mist light',
      'night dark', 'charcoal dark', 'black dark', 'forest dark',
      ...Object.keys(tokens.sky.scenes).map((id) => `${id} null`),
    ],
  );
  // `fixed` marks a sky of one colour or a picture; Day and Night keep the weather.
  assert.deepEqual(THEMES.filter((t) => !t.fixed).map((t) => t.id), ['sky', 'day', 'night']);
  // Only a painted theme is marked as one: without the mark, no mode is the living sky.
  assert.deepEqual(THEMES.filter((t) => 'scene' in t).map((t) => [t.id, t.scene]),
    Object.keys(tokens.sky.scenes).map((id) => [id, true]));
  // What a preview draws: Follow the sky shows four hours of its day, a painted
  // theme its day and its night.
  const plain = THEMES.filter((t) => !t.scene);
  assert.deepEqual(plain.map((t) => t.skies.length), [4, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  for (const { id, skies } of THEMES.filter((t) => t.scene)) {
    const { day, night } = tokens.sky.scenes[id];
    assert.deepEqual(skies.map((s) => s.field), [day.field, night.field], id);
  }
  assert.equal(THEMES[3].skies[0].field, tokens.sky.themes.garden.field);
  assert.ok(!text.includes(String.fromCodePoint(0x2014)));
});

// The first block whose selector is exactly `selector`.
const blockOf = (selector) => {
  const at = css.indexOf(`\n${selector} {\n`);
  assert.ok(at >= 0, `no block for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};

test('the white light and the panel backing are variables of both looks', () => {
  for (const [selector, fill, backing] of [[':root', '#FFFFFF', '62%'], ['.dark', '#EEF1FC', '78%']]) {
    const block = blockOf(selector);
    assert.ok(block.includes(`--menu-light: ${fill};`), selector);
    assert.ok(block.includes('--menu-light-label: #14181F;'), selector);
    assert.match(block, /--menu-light-shadow: [^;]+;/);
    assert.ok(block.includes(`--menu-panel-backing: ${backing};`), selector);
  }
});

test('clear glass swaps the left menu\'s fill and the blur of every menu, by day and by night', () => {
  const day = blockOf(':root[data-menu-glass="clear"]');
  assert.ok(day.includes('--menu-fill-left: linear-gradient(180deg, rgba(220, 232, 247, 0.24), rgba(220, 232, 247, 0.12));'));
  assert.ok(day.includes('--menu-blur: 6px;'));
  const night = blockOf(':root.dark[data-menu-glass="clear"]');
  assert.ok(night.includes('--menu-fill-left: linear-gradient(180deg, rgba(6, 10, 22, 0.5), rgba(6, 10, 22, 0.5));'));
  assert.ok(night.includes('--menu-blur: 10px;'));
});

// The page scrolls on behind the bars at the bottom and the top, and dark
// content there would swallow the labels on a thinner fill.
test('the fill of the bars is the same with and without clear glass, in every theme', () => {
  const blocks = [...css.matchAll(/^(:root[^{\n]*\[data-menu-glass="clear"\]) \{\n([^}]*)\}/gm)];
  assert.equal(blocks.length, 2 + Object.values(tokens.sky.themes).filter((theme) => theme.mode === 'dark').length);
  for (const [, selector, body] of blocks) assert.doesNotMatch(body, /--menu-fill:/, selector);
  // Without it the left menu has the bars' fill, wherever a look brings one.
  const fills = [...css.matchAll(/--menu-fill: ([^;]+);\n\s*--menu-fill-left: ([^;]+);/g)];
  assert.equal(fills.length, css.match(/--menu-fill: /g).length);
  for (const [, bars, left] of fills) assert.equal(left, bars);
});

test('a dark theme keeps its own colour in clear glass, a light one takes the day\'s', () => {
  const night = css.indexOf(':root.dark[data-menu-glass="clear"] {');
  for (const [id, theme] of Object.entries(tokens.sky.themes)) {
    const selector = `:root[data-sky-phase="${id}"][data-menu-glass="clear"]`;
    if (theme.mode === 'light') {
      assert.ok(!css.includes(selector), id);
      continue;
    }
    // Later than the night's, which has the same specificity.
    assert.ok(css.indexOf(selector) > night, id);
    const { fill } = lookOf(tokens, id).menu;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
    assert.ok(
      blockOf(selector).includes(`--menu-fill-left: linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.5), rgba(${r}, ${g}, ${b}, 0.5));`),
      id,
    );
  }
});

// The painted themes (tokens.json sky.scenes): a picture by day and one by night,
// each on one of the two modes, naming only the colours that differ from it.
test('the painted themes are the painted pictures, each light by day and dark by night', () => {
  assert.ok(Object.keys(tokens.sky.scenes).length > 0);
  assert.deepEqual(Object.keys(tokens.sky.scenes).sort(), Object.keys(pictures).sort());
  assert.deepEqual(
    sceneColours(tokens).map((c) => [c.id, c.scene, c.time, c.mode]),
    Object.keys(tokens.sky.scenes).flatMap((id) => [
      [`${id}-day`, id, 'day', 'light'],
      [`${id}-night`, id, 'night', 'dark'],
    ]),
  );
  // No id stands for two things.
  const ids = [
    'light', 'dark', ...Object.keys(tokens.sky.phases), ...Object.keys(tokens.sky.themes),
    ...Object.keys(tokens.sky.scenes), ...sceneColours(tokens).map((c) => c.id),
  ];
  assert.equal(new Set(ids).size, ids.length);
});

test('a scene has one block for the day and one for the night: its sky, its soft picture and what it names', () => {
  for (const c of sceneColours(tokens)) {
    const own = tokens.sky.scenes[c.scene][c.time];
    const look = lookOf(tokens, c.id);
    const fill = ({ fill: hex, alpha }) =>
      `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${alpha})`;
    assert.deepEqual(themeBlock(c.id).split('\n').slice(1).filter(Boolean), [
      `  --sky-field: ${c.field};`,
      `  --sky-glow: ${c.glow};`,
      `  --sky-ground: ${c.ground};`,
      `  --sky-glow-opacity: ${c.glowOpacity};`,
      `  --scene-soft: var(--scene-soft-${c.id});`,
      ...Object.entries(own.semantic ?? {}).map(([name, hex]) => `  --pp-${name}: ${hex};`),
      ...(own.glassAlpha ? [`  --glass-fill: ${fill(look.glass)};`] : []),
      ...(own.sheetAlpha ? [`  --sheet-fill: ${fill(look.sheet)};`] : []),
      ...(own.menuLabel ? [`  --menu-label: ${own.menuLabel};`] : []),
      ...(own.menuSaturate ? [`  --menu-saturate: ${own.menuSaturate};`, `  --control-saturate: ${own.menuSaturate};`] : []),
      ...(own.menuLimit ? [`  --menu-limit: ${own.menuLimit};`] : []),
      `  --scene-halo: ${tokens.sky.sceneHalo[c.mode]};`,
    ]);
    assert.equal(css.split(`:root[data-sky-phase="${c.id}"]`).length, 2, `${c.id} has one block`);
  }
  // The soft pictures are the scenes' alone.
  assert.equal(css.match(/--scene-soft:/g).length, sceneColours(tokens).length);
});

// Settings shows the scenes whatever the theme, so each soft picture has a name on
// the root; it is in the CSS once, and never in the JavaScript.
test('every soft picture is in the CSS once, by the name the previews use', () => {
  const themes = buildThemes(tokens);
  for (const c of sceneColours(tokens)) {
    const { soft } = pictures[c.scene][c.time];
    assert.equal(css.split(soft).length, 2, c.id);
    assert.ok(css.includes(`\n  --scene-soft-${c.id}: url(${soft});\n`), c.id);
    assert.ok(themes.includes(`"picture": "${c.id}"`), c.id);
  }
  assert.doesNotMatch(themes, /data:/);
});

test('a scene wears its mode, but for the colours it names', () => {
  for (const c of sceneColours(tokens)) {
    const { semantic, glassAlpha, sheetAlpha, menuLabel, menuSaturate, menuLimit } = tokens.sky.scenes[c.scene][c.time];
    const mode = lookOf(tokens, c.mode);
    assert.deepEqual(lookOf(tokens, c.id), {
      ...mode,
      semantic: { ...mode.semantic, ...semantic },
      glass: { ...mode.glass, alpha: glassAlpha ?? mode.glass.alpha },
      sheet: { ...mode.sheet, alpha: sheetAlpha ?? mode.sheet.alpha },
      menu: {
        ...mode.menu,
        label: menuLabel ?? mode.menu.label,
        saturate: menuSaturate ?? mode.menu.saturate,
        limit: menuLimit ?? mode.menu.limit,
      },
    });
    for (const [role, hex] of Object.entries(semantic ?? {})) assert.notEqual(hex, mode.semantic[role], `${c.id} ${role}`);
  }
});

// Clear glass on a picture is that of its mode: its block sets no fill and no blur
// of the menu, so the day's and the night's reach it.
test('clear glass on a scene has the fills of its mode', () => {
  for (const c of sceneColours(tokens)) {
    assert.doesNotMatch(themeBlock(c.id), /--menu-(fill|blur)/, c.id);
    assert.ok(!css.includes(`:root[data-sky-phase="${c.id}"][data-menu-glass`), c.id);
    const [own, mode] = [lookOf(tokens, c.id).menu, lookOf(tokens, c.mode).menu];
    assert.deepEqual([own.fill, own.clear], [mode.fill, mode.clear], c.id);
  }
});

// What a scene names beside its picture is little, and a name the build does not
// know would be lost without a word: the page would keep the colour of the mode.
test('a scene with a name the build does not know stops the build', () => {
  const [id] = Object.keys(tokens.sky.scenes);
  const withDay = (change) => {
    const copy = structuredClone(tokens);
    change(copy.sky.scenes[id].day, copy.sky.scenes[id]);
    return () => buildCss(copy, pictures);
  };
  assert.doesNotThrow(withDay(() => {}));
  assert.throws(withDay((day) => { day.glasAlpha = 0.6; }), new RegExp(`${id}.*day.*glasAlpha`));
  assert.throws(withDay((day) => { day.menu = '#FFFFFF'; }), /menu/);
  assert.throws(withDay((day) => { day.semantic = { 'link-skyy': '#0C1A5A' }; }), /link-skyy/);
  assert.throws(withDay((day) => { delete day.ground; }), /ground/);
  assert.throws(withDay((day, scene) => { scene.dusk = day; }), /dusk/);
  assert.throws(withDay((day, scene) => { delete scene.night; }), /night/);
});

// Over a picture the glass of the menu would turn its colour loud: by day a scene
// has a calmer one. The buttons on the sky (glass-control) take the same.
test('by day the glass of the menu is calmer on a picture than on the sky', () => {
  for (const c of sceneColours(tokens).filter(({ mode }) => mode === 'light')) {
    const [own, mode] = [lookOf(tokens, c.id), lookOf(tokens, c.mode)].map((look) => parseInt(look.menu.saturate, 10));
    assert.ok(own < mode && own >= 100, `${c.id}: ${own} of ${mode}`);
  }
  const index = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const control = index.slice(index.indexOf('@utility glass-control {'));
  assert.equal(control.slice(0, control.indexOf('}')).match(/saturate\(var\(--control-saturate, 160%\)\)/g)?.length, 2);
});

// Words straight on a picture have a halo in the colour of its mode; a sky has none.
test('the halo is the scenes\' alone', () => {
  assert.equal(css.match(/--scene-halo:/g).length, sceneColours(tokens).length);
  assert.notEqual(tokens.sky.sceneHalo.light, tokens.sky.sceneHalo.dark);
});
