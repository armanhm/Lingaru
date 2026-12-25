import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSky } from "../../contexts/SkyContext";

const FADE_MS = 3000;

// Six fixed stars (percent positions), drawn at night and on the dark themes.
const STARS = [
  [12, 14],
  [27, 32],
  [46, 10],
  [63, 26],
  [81, 12],
  [90, 38],
];

const VARS = {
  field: "--sky-field",
  glow: "--sky-glow",
  ground: "--sky-ground",
  glowOpacity: "--sky-glow-opacity",
};

function snapshot() {
  const style = getComputedStyle(document.documentElement);
  const read = (name) => style.getPropertyValue(name).trim();
  return {
    field: read(VARS.field),
    glow: read(VARS.glow),
    ground: read(VARS.ground),
    glowOpacity: read(VARS.glowOpacity),
  };
}

function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Layer({ colors, stars, style }) {
  const c = colors || {
    field: `var(${VARS.field})`,
    glow: `var(${VARS.glow})`,
    ground: `var(${VARS.ground})`,
    glowOpacity: `var(${VARS.glowOpacity})`,
  };
  return (
    <div className="absolute inset-0" style={{ background: c.field, ...style }}>
      <div
        data-glow
        className="absolute left-1/2 top-[-20%] h-[70%] w-[120%] -translate-x-1/2 rounded-full"
        style={{ background: c.glow, filter: "blur(90px)", opacity: c.glowOpacity }}
      />
      {/* The ground: a very wide ellipse centred on the bottom edge and
          strongly blurred, a soft hill with no visible edge. */}
      <div
        data-ground
        className="absolute bottom-[-24%] left-1/2 h-[48%] w-[150%] -translate-x-1/2 rounded-[50%]"
        style={{ background: c.ground, filter: "blur(48px)" }}
      />
      {stars &&
        STARS.map(([x, y]) => (
          <span
            key={x}
            data-star
            className="absolute size-[3px] rounded-full bg-white/80"
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        ))}
    </div>
  );
}

// The sky behind the app. The colours come from the --sky-* variables the provider's
// attributes select. When the sky or the theme changes, the previous colours stay on a
// second layer that fades out over three seconds (one CSS transition, no loop); with
// reduced motion the change is immediate. A change during a fade starts it again, whole:
// the layer has a transition only on its way out.
export default function SkyBackdrop() {
  const { phase, weather, dark } = useSky();
  const key = `${phase}|${weather}`;
  const last = useRef(null);
  const [fade, setFade] = useState(null); // { colors, out }

  // Runs before the provider writes the new attributes, so this still reads the old sky.
  useLayoutEffect(() => {
    if (last.current !== null && last.current !== key && !reducedMotion()) {
      setFade({ colors: snapshot(), out: false });
    }
    last.current = key;
  }, [key]);

  const fading = fade !== null;
  const out = fade?.out;
  useEffect(() => {
    if (!fading) return undefined;
    const start = requestAnimationFrame(() => setFade((f) => f && { ...f, out: true }));
    const end = setTimeout(() => setFade(null), FADE_MS + 100);
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(end);
    };
  }, [fading, key]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <Layer stars={dark} />
      {fade && (
        <Layer
          colors={fade.colors}
          stars={false}
          style={{ opacity: out ? 0 : 1, transition: out ? `opacity ${FADE_MS}ms ease-in-out` : "none" }}
        />
      )}
    </div>
  );
}
