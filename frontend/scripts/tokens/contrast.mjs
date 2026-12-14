// WCAG 2.x contrast ratio between two #RRGGBB colours.

function channel(hex, i) {
  const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex) {
  return 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
}

export function contrastRatio(hexA, hexB) {
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const toHex = (n) => n.toString(16).padStart(2, '0').toUpperCase();

// `fgHex` at opacity `alpha` laid over `bgHex`, per channel, as #RRGGBB.
export function composite(fgHex, alpha, bgHex) {
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const f = parseInt(fgHex.slice(1 + i * 2, 3 + i * 2), 16);
    const b = parseInt(bgHex.slice(1 + i * 2, 3 + i * 2), 16);
    out += toHex(Math.round(alpha * f + (1 - alpha) * b));
  }
  return out;
}
