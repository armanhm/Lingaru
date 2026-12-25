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

// The painted scenes, by day and by night. `id` is what the page wears as its
// phase: "mountains-day". The colours are those behind and around the picture;
// the picture itself is measured in scenes.data.json.
export function sceneColours(tokens) {
  return Object.entries(tokens.sky.scenes).flatMap(([scene, times]) =>
    Object.entries(times).map(([time, c]) => ({
      id: `${scene}-${time}`,
      scene,
      time,
      mode: c.mode,
      field: c.field,
      glow: c.glow,
      ground: c.ground,
      glowOpacity: c.glowOpacity,
    })),
  );
}

// What a theme or a scene ("mountains-day") names for itself; nothing for a mode.
export function ownColours(tokens, id) {
  const cut = id.lastIndexOf('-');
  return tokens.sky.themes[id] ?? tokens.sky.scenes[id.slice(0, cut)]?.[id.slice(cut + 1)] ?? {};
}

// Every colour that lies on a sky, for `id`: a mode ("light" or "dark", what
// the living sky wears), a theme or a scene by day or by night, which is its mode
// with its own surfaces.
export function lookOf(tokens, id) {
  const theme = ownColours(tokens, id);
  const mode = theme.mode ?? id;
  const { glass, sheet, bubble, menu } = tokens.sky;
  const fill = (layer, own, alpha) => ({
    ...layer[mode], ...(own ? { fill: own } : {}), ...(alpha ? { alpha } : {}),
  });
  return {
    mode,
    semantic: {
      ...Object.fromEntries(Object.entries(tokens.semantic).map(([name, v]) => [name, v[mode]])),
      ...theme.semantic,
    },
    ramps: { ...tokens.ramps, surface: { ...tokens.ramps.surface, ...theme.surface } },
    glass: fill(glass, theme.glass, theme.glassAlpha),
    sheet: fill(sheet, theme.sheet, theme.sheetAlpha),
    bubble: bubble[mode],
    menu: {
      ...fill(menu, theme.menu),
      ...(theme.menuSolid ? { solid: theme.menuSolid } : {}),
      ...(theme.menuLabel ? { label: theme.menuLabel } : {}),
      ...(theme.menuSaturate ? { saturate: theme.menuSaturate } : {}),
      ...(theme.menuLimit ? { limit: theme.menuLimit } : {}),
    },
    extras: theme.extras ?? {},
  };
}
