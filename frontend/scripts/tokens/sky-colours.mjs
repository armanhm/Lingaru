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
