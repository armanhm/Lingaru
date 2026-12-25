// The sky colours, shared by the token build (Node) and the UI kit (browser):
// no Node imports here.

const toHex = (n) => n.toString(16).padStart(2, '0').toUpperCase();

// Linear mix of two #RRGGBB colours: `amount` of b, the rest a.
export function mixHex(a, b, amount) {
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const x = parseInt(a.slice(1 + i * 2, 3 + i * 2), 16);
    const y = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
    out += toHex(Math.round((1 - amount) * x + amount * y));
  }
  return out;
}

// The shipped sky colours: one entry per phase x weather, with the weather
// mix taken for the phase's mode (night uses the dark mixes).
export function skyColours(tokens) {
  const out = [];
  for (const [phase, p] of Object.entries(tokens.sky.phases)) {
    for (const weather of ['clear', ...Object.keys(tokens.sky.weather)]) {
      const w = tokens.sky.weather[weather]?.[p.mode];
      const tint = (hex) => (w ? mixHex(hex, w.mix, w.amount) : hex);
      out.push({
        phase,
        weather,
        mode: p.mode,
        field: tint(p.field),
        glow: tint(p.glow),
        ground: tint(p.ground),
        glowOpacity: p.glowOpacity,
      });
    }
  }
  return out;
}

// The themes' skies, in the order of tokens.json: one colour each, with no
// weather mixed in.
export function themeColours(tokens) {
  return Object.entries(tokens.sky.themes).map(([theme, t]) => ({
    theme,
    mode: t.mode,
    field: t.field,
    glow: t.glow,
    ground: t.ground,
    glowOpacity: t.glowOpacity,
  }));
}

// Every colour that lies on a sky, for `id`: a mode ("light" or "dark", what
// the living sky wears) or a theme, which is its mode with its own surfaces.
export function lookOf(tokens, id) {
  const theme = tokens.sky.themes[id] ?? {};
  const mode = theme.mode ?? id;
  const { glass, sheet, bubble, menu } = tokens.sky;
  const fill = (layer, own) => (own ? { ...layer[mode], fill: own } : layer[mode]);
  return {
    mode,
    semantic: {
      ...Object.fromEntries(Object.entries(tokens.semantic).map(([name, v]) => [name, v[mode]])),
      ...theme.semantic,
    },
    ramps: { ...tokens.ramps, surface: { ...tokens.ramps.surface, ...theme.surface } },
    glass: fill(glass, theme.glass),
    sheet: fill(sheet, theme.sheet),
    bubble: bubble[mode],
    menu: { ...fill(menu, theme.menu), ...(theme.menuSolid ? { solid: theme.menuSolid } : {}) },
    extras: theme.extras ?? {},
  };
}
