import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCss, buildArtifactTokens, mixHex } from './build.mjs';

const tokens = JSON.parse(
  readFileSync(new URL('../../src/design/tokens.json', import.meta.url), 'utf8'),
);
const css = buildCss(tokens);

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
  '--menu-fill:', '--menu-blur:', '--menu-saturate:', '--menu-edge:', '--menu-shadow:',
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
