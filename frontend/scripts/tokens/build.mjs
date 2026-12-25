// Generates src/design/tokens.css, src/design/themes.js and design/paper.tokens.json
// from src/design/tokens.json and the soft pictures of src/design/scenes.data.json.
// Usage: node scripts/tokens/build.mjs [--check]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lookOf, mixHex, ownColours, sceneColours, skyColours, themeColours } from './sky-colours.mjs';

export { lookOf, mixHex, sceneColours, skyColours, themeColours };

const root = new URL('../../', import.meta.url);
const SOURCE = new URL('src/design/tokens.json', root);
const PICTURES = new URL('src/design/scenes.data.json', root);
const CSS_OUT = new URL('src/design/tokens.css', root);
const THEMES_OUT = new URL('src/design/themes.js', root);
const ARTIFACT_OUT = new URL('design/paper.tokens.json', root);

const rgba = (hex, alpha) =>
  `rgba(${[0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)).join(', ')}, ${alpha})`;

const rem = (px) => `${+(px / 16).toFixed(4)}rem`;

// The glass menu's look for one mode (sky.menu.light: liquid glass;
// sky.menu.dark: smoked dock), as the variables the glass-menu utility reads.
function menuVars(m) {
  const ind = m.indicator;
  return [
    ...menuFills(m),
    `  --menu-blur: ${m.blur};`,
    `  --menu-saturate: ${m.saturate};`,
    `  --menu-limit: ${m.limit};`,
    `  --menu-edge: ${m.edge};`,
    `  --menu-shadow: ${m.shadow};`,
    `  --menu-rim: ${m.rim ?? 'none'};`,
    `  --menu-indicator: radial-gradient(120% 140% at 50% 0%, ${rgba(ind.fill, ind.alphaTop)}, ${rgba(ind.fill, ind.alphaMid)} 60%, ${rgba(ind.fill, ind.alphaEdge)});`,
    `  --menu-indicator-shadow: ${m.indicatorShadow};`,
    `  --menu-hover: ${rgba(m.hover.fill, m.hover.alpha)};`,
    `  --menu-label: ${m.label};`,
    `  --menu-label-on: ${m.labelOn};`,
    `  --menu-label-shadow: ${m.labelShadow};`,
    `  --menu-dot: ${m.dot ?? 'transparent'};`,
    `  --menu-solid: ${m.solid};`,
    // The white light on the chosen place, and how solid the panel beside the menu is.
    `  --menu-light: ${m.chosenLight.fill};`,
    `  --menu-light-label: ${m.chosenLight.label};`,
    `  --menu-light-shadow: ${m.chosenLight.shadow};`,
    `  --menu-panel-backing: ${Math.round(m.panelBacking * 100)}%;`,
  ];
}

const menuGradient = (m) => `linear-gradient(180deg, ${rgba(m.fill, m.alphaTop)}, ${rgba(m.fill, m.alphaBottom)})`;
// The bars' fill, and that of the left menu and its panel (.side-menu and
// .side-panel in index.css), which differ only in Clear glass.
const menuFills = (m) => [`  --menu-fill: ${menuGradient(m)};`, `  --menu-fill-left: ${menuGradient(m)};`];

// Clear glass (lib/menuGlass.js): the attribute on the root swaps the left
// menu's fill, and the blur of the menu wherever it is. The bars at the bottom
// and the top keep their fill: the page scrolls on behind them, and dark content
// there would swallow the labels on a thinner one. A dark theme keeps its own
// colour; its two attribute selectors and the root's match the night's three
// and, standing later, win.
// A light theme and a painted scene bring no menu of their own, so the clear glass
// of their mode is theirs.
function clearGlass(tokens) {
  const block = (selector, lines) => [`${selector} {`, ...lines, '}', ''];
  const clearFill = (m) => `  --menu-fill-left: ${menuGradient({ ...m, ...m.clear })};`;
  const lines = (m) => [clearFill(m), `  --menu-blur: ${m.clear.blur};`];
  const own = Object.entries(tokens.sky.themes).filter(([, theme]) => theme.menu);
  return [
    ...block(':root[data-menu-glass="clear"]', lines(tokens.sky.menu.light)),
    ...block(':root.dark[data-menu-glass="clear"]', lines(tokens.sky.menu.dark)),
    ...own.flatMap(([id]) =>
      block(`:root[data-sky-phase="${id}"][data-menu-glass="clear"]`, [clearFill(lookOf(tokens, id).menu)]),
    ),
  ];
}

// The learner's chat bubble where blur or transparency is not available: the
// same tint, over the card.
const bubbleSolid = (look) =>
  `  --bubble-solid: ${mixHex(look.semantic.card, look.bubble.fill, look.bubble.alpha)};`;

// The surfaces a theme or a scene names for itself, over those of its mode
// (.dark): what it does not name is not written.
function ownSurfaces(tokens, id) {
  const own = ownColours(tokens, id);
  const look = lookOf(tokens, id);
  const { glass, sheet, menu } = look;
  const lines = (values, prefix) => Object.entries(values ?? {}).map(([name, hex]) => `  --${prefix}${name}: ${hex};`);
  return [
    ...lines(own.semantic, 'pp-'),
    ...lines(own.surface, 'color-surface-'),
    ...(own.glass || own.glassAlpha ? [`  --glass-fill: ${rgba(glass.fill, glass.alpha)};`] : []),
    ...(own.sheet || own.sheetAlpha ? [`  --sheet-fill: ${rgba(sheet.fill, sheet.alpha)};`] : []),
    ...(own.semantic?.card ? [bubbleSolid(look)] : []),
    ...(own.menu ? menuFills(menu) : []),
    ...(own.menuSolid ? [`  --menu-solid: ${menu.solid};`] : []),
    ...(own.menuLabel ? [`  --menu-label: ${menu.label};`] : []),
    // The buttons on the sky (glass-control) are as calm as the menu.
    ...(own.menuSaturate ? [`  --menu-saturate: ${menu.saturate};`, `  --control-saturate: ${menu.saturate};`] : []),
    ...(own.menuLimit ? [`  --menu-limit: ${menu.limit};`] : []),
    ...lines(own.extras, ''),
  ];
}

// What a scene must have by day and by night, and what it may name beside that
// (scenesUsage in tokens.json).
const SCENE_NEEDS = ['mode', 'field', 'glow', 'glowOpacity', 'ground'];
const SCENE_MAY = ['glassAlpha', 'sheetAlpha', 'menuLabel', 'menuSaturate', 'menuLimit', 'semantic'];

// A misspelled name would be lost without a word, and the page would keep the
// colour of the mode: the build stops instead.
function checkScenes(tokens) {
  const compare = (where, names, needs, may = []) => {
    const missing = needs.filter((name) => !names.includes(name));
    const unknown = names.filter((name) => !needs.includes(name) && !may.includes(name));
    if (missing.length) throw new Error(`tokens.json, ${where}: missing ${missing.join(', ')}`);
    if (unknown.length) throw new Error(`tokens.json, ${where}: unknown ${unknown.join(', ')}`);
  };
  for (const [id, times] of Object.entries(tokens.sky.scenes)) {
    compare(`scene ${id}`, Object.keys(times), ['day', 'night']);
    for (const [time, own] of Object.entries(times)) {
      compare(`scene ${id}, ${time}`, Object.keys(own), SCENE_NEEDS, SCENE_MAY);
      compare(`scene ${id}, ${time}, semantic`, Object.keys(own.semantic ?? {}), [], Object.keys(tokens.semantic));
    }
  }
}

// `pictures` is scenes.data.json: the soft version of each picture is in the CSS,
// so that the first paint has it.
export function buildCss(tokens, pictures) {
  checkScenes(tokens);
  const out = [
    '/* Generated by scripts/tokens/build.mjs from tokens.json. Do not edit by hand. */',
    '@theme {',
  ];
  for (const [ramp, steps] of Object.entries(tokens.ramps)) {
    for (const [step, hex] of Object.entries(steps)) {
      out.push(`  --color-${ramp}-${step}: ${hex};`);
    }
  }
  for (const [alias, ramp] of Object.entries(tokens.aliases)) {
    for (const step of Object.keys(tokens.ramps[ramp])) {
      out.push(`  --color-${alias}-${step}: var(--color-${ramp}-${step});`);
    }
  }
  for (const [name, value] of Object.entries(tokens.fonts)) {
    out.push(`  --font-${name}: ${value};`);
  }
  for (const [name, r] of Object.entries(tokens.radius)) {
    out.push(`  --radius-${name}: ${r.value};`);
  }
  for (const [name, t] of Object.entries(tokens.type)) {
    if (t.family) continue; // emitted as @utility below
    out.push(`  --text-${name}: ${rem(t.size)};`);
    out.push(`  --text-${name}--line-height: ${t.lineHeight};`);
    if (t.letterSpacing) out.push(`  --text-${name}--letter-spacing: ${t.letterSpacing};`);
    if (t.weight) out.push(`  --text-${name}--font-weight: ${t.weight};`);
  }
  out.push('}', '');
  for (const [selector, mode] of [[':root', 'light'], ['.dark', 'dark']]) {
    out.push(`${selector} {`);
    for (const [name, v] of Object.entries(tokens.semantic)) {
      out.push(`  --pp-${name}: ${v[mode]};`);
    }
    const glass = tokens.sky.glass[mode];
    const sheet = tokens.sky.sheet[mode];
    const bubble = tokens.sky.bubble[mode];
    out.push(
      `  --glass-fill: ${rgba(glass.fill, glass.alpha)};`,
      `  --glass-edge: ${glass.edge};`,
      `  --glass-blur: ${glass.blur};`,
      // The limit of the pills, and which side of it the page is kept on (.bar-limit).
      `  --control-limit: ${glass.limit};`,
      `  --bar-blend: ${mode === 'dark' ? 'darken' : 'lighten'};`,
      `  --sheet-fill: ${rgba(sheet.fill, sheet.alpha)};`,
      // The learner's chat bubble: the accent tint over the sky.
      `  --bubble-fill: ${rgba(bubble.fill, bubble.alpha)};`,
      bubbleSolid(lookOf(tokens, mode)),
      ...menuVars(tokens.sky.menu[mode]),
    );
    out.push('}', '');
  }
  // Exam mode is test software, not the app theme: one value, light or dark.
  out.push(':root {');
  for (const [name, v] of Object.entries(tokens.exam)) out.push(`  --exam-${name}: ${v.value};`);
  out.push('}', '');
  for (const c of skyColours(tokens)) {
    out.push(
      `:root[data-sky-phase="${c.phase}"][data-sky-weather="${c.weather}"] {`,
      `  --sky-field: ${c.field};`,
      `  --sky-glow: ${c.glow};`,
      `  --sky-ground: ${c.ground};`,
      `  --sky-glow-opacity: ${c.glowOpacity};`,
      '}',
      '',
    );
  }
  // A theme takes the place of the phase, with no weather in the selector. Two
  // selectors against .dark's one, so its surfaces win wherever they stand.
  for (const c of themeColours(tokens)) {
    out.push(
      `:root[data-sky-phase="${c.theme}"] {`,
      `  --sky-field: ${c.field};`,
      `  --sky-glow: ${c.glow};`,
      `  --sky-ground: ${c.ground};`,
      `  --sky-glow-opacity: ${c.glowOpacity};`,
      ...ownSurfaces(tokens, c.theme),
      '}',
      '',
    );
  }
  // The soft version of every picture, by name: Settings shows them all, whatever
  // the theme.
  out.push(':root {');
  for (const c of sceneColours(tokens)) out.push(`  --scene-soft-${c.id}: url(${pictures[c.scene][c.time].soft});`);
  out.push('}', '');
  // A painted scene does the same as a theme, once by day and once by night.
  for (const c of sceneColours(tokens)) {
    out.push(
      `:root[data-sky-phase="${c.id}"] {`,
      `  --sky-field: ${c.field};`,
      `  --sky-glow: ${c.glow};`,
      `  --sky-ground: ${c.ground};`,
      `  --sky-glow-opacity: ${c.glowOpacity};`,
      `  --scene-soft: var(--scene-soft-${c.id});`,
      ...ownSurfaces(tokens, c.id),
      `  --scene-halo: ${tokens.sky.sceneHalo[c.mode]};`,
      '}',
      '',
    );
  }
  out.push(...clearGlass(tokens));
  for (const [name, t] of Object.entries(tokens.type)) {
    if (!t.family) continue;
    out.push(
      `@utility text-${name} {`,
      `  font-family: var(--font-${t.family});`,
      `  font-size: ${rem(t.size)};`,
      `  line-height: ${t.lineHeight};`,
      `  font-weight: ${t.weight} !important;`,
      `  letter-spacing: ${t.letterSpacing ?? 'normal'};`,
      '}',
      '',
    );
  }
  out.push('@theme inline {');
  for (const name of Object.keys(tokens.semantic)) {
    out.push(`  --color-${name}: var(--pp-${name});`);
  }
  for (const name of Object.keys(tokens.exam)) {
    out.push(`  --color-exam-${name}: var(--exam-${name});`);
  }
  out.push('}', '');
  return out.join('\n');
}

// The list of themes for the app: the living sky, then the light ones (Day
// first), then the dark ones (Night first), then the painted scenes. `fixed`
// marks a theme without weather: a sky of one colour or a picture; `scene` marks
// a picture, whose mode follows its day and its night. `skies` are what a preview
// draws, each with the panel, the ink and the accent that lie on it; `picture`
// names the soft picture of a scene (--scene-soft-<picture>).
export function buildThemes(tokens) {
  const { phases } = tokens.sky;
  const sky = (c, id) => {
    const look = lookOf(tokens, id);
    return {
      field: c.field,
      glow: rgba(c.glow, c.glowOpacity),
      ground: c.ground,
      panel: rgba(look.sheet.fill, look.sheet.alpha),
      ink: look.semantic['fg-3'],
      accent: look.semantic.accent,
    };
  };
  const phase = (name) => sky(phases[name], phases[name].mode);
  const fixed = themeColours(tokens).map((c) => ({
    id: c.theme, mode: c.mode, fixed: true, skies: [sky(c, c.theme)],
  }));
  const themes = [
    { id: 'sky', mode: null, fixed: false, skies: ['dawn', 'day', 'evening', 'night'].map(phase) },
    { id: 'day', mode: 'light', fixed: false, skies: [phase('day')] },
    ...fixed.filter((t) => t.mode === 'light'),
    { id: 'night', mode: 'dark', fixed: false, skies: [phase('night')] },
    ...fixed.filter((t) => t.mode === 'dark'),
    ...Object.keys(tokens.sky.scenes).map((id) => ({
      id,
      mode: null,
      fixed: true,
      scene: true,
      skies: sceneColours(tokens).filter((c) => c.scene === id).map((c) => ({ picture: c.id, ...sky(c, c.id) })),
    })),
  ];
  return [
    '// Generated by scripts/tokens/build.mjs from tokens.json (sky.themes, sky.scenes). Do not edit by hand.',
    '// The themes in the order Settings shows them. `mode` is null for the living sky and for a',
    '// painted scene (`scene`), which has a day and a night. `fixed` marks a theme without weather,',
    '// and `skies` are the colours a preview draws, `picture` its soft picture (--scene-soft-<picture>).',
    `export const THEMES = ${JSON.stringify(themes, null, 2)};`,
    '',
  ].join('\n');
}

const style = (name, t) => ({
  name,
  fontSize: `${t.size}px`,
  lineHeight: t.lineHeight,
  fontWeight: t.weight ?? 400,
  ...(t.letterSpacing ? { letterSpacing: t.letterSpacing } : {}),
});

export function buildArtifactTokens(tokens) {
  const colour = Object.entries(tokens.semantic).map(([name, v]) => ({
    name,
    value: { light: v.light, dark: v.dark },
    usage: v.usage,
  }));
  const { menu } = tokens.sky;
  colour.push(
    {
      name: 'menu-label',
      value: { light: menu.light.label, dark: menu.dark.label },
      usage: "A place's icon and label in the glass menu (liquid glass by day, smoked dock by night).",
    },
    {
      name: 'menu-label-on',
      value: { light: menu.light.labelOn, dark: menu.dark.labelOn },
      usage: 'The chosen or hovered place in the glass menu.',
    },
  );
  for (const [name, v] of Object.entries(tokens.exam)) {
    colour.push({ name: `exam-${name}`, value: v.value, usage: v.usage });
  }
  for (const [ramp, steps] of Object.entries(tokens.ramps)) {
    for (const [step, hex] of Object.entries(steps)) {
      colour.push({ name: `${ramp}-${step}`, value: hex, usage: `${ramp} ramp.` });
    }
  }
  const pick = (names) => names.map((n) => style(n, tokens.type[n]));
  return {
    name: 'Lingaru Paper',
    version: 1,
    color: {
      themes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
      ],
      tokens: colour,
    },
    type: {
      fonts: [],
      families: {
        serif: '"Onest", ui-sans-serif, system-ui, sans-serif',
        sans: '"Onest", ui-sans-serif, system-ui, sans-serif',
        mono: '"JetBrains Mono", ui-monospace, monospace',
      },
      groups: [
        { name: 'Headings', family: 'serif', styles: pick(['display', 'h1', 'h2', 'h3']) },
        {
          name: 'Text',
          family: 'sans',
          styles: pick(['h4', 'body-lg', 'body', 'small', 'caption', 'eyebrow']),
        },
      ],
    },
    spacing: {
      tokens: tokens.space.map((s, i) => ({
        name: `space-${i + 1}`,
        value: `${s.value}px`,
        usage: s.usage,
      })),
    },
    radius: {
      tokens: Object.entries(tokens.radius).map(([k, r]) => ({
        name: `radius-${k}`,
        value: r.value,
        usage: r.usage,
      })),
    },
  };
}

function main() {
  const tokens = JSON.parse(readFileSync(SOURCE, 'utf8'));
  const pictures = JSON.parse(readFileSync(PICTURES, 'utf8'));
  const files = [
    [CSS_OUT, buildCss(tokens, pictures)],
    [THEMES_OUT, buildThemes(tokens)],
    [ARTIFACT_OUT, JSON.stringify(buildArtifactTokens(tokens), null, 2) + '\n'],
  ];
  if (process.argv.includes('--check')) {
    const stale = files.filter(
      ([url, text]) => !existsSync(url) || readFileSync(url, 'utf8') !== text,
    );
    if (stale.length) {
      for (const [url] of stale) console.error(`stale: ${fileURLToPath(url)}`);
      console.error('Run `npm run tokens` and commit the result.');
      process.exit(1);
    }
    return;
  }
  for (const [url, text] of files) writeFileSync(url, text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
