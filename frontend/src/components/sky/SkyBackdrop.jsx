import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSky } from "../../contexts/SkyContext";

// The living sky moves on slowly. A theme the learner chose arrives quickly: the
// text wears its colours at once, and must not wait on the old sky.
// It starts fast, so that most of the old sky is gone in the first half.
const SKY_MS = 3000;
const CHOICE_MS = 300;
const EASE = { [SKY_MS]: "ease-in-out", [CHOICE_MS]: "ease-out" };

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

const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
function channels(hex) {
  const digits = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
}

// `share` of the colour `a` over `b`; a colour that is no hex is taken as `b`.
function mix(a, b, share) {
  if (!HEX.test(a) || !HEX.test(b)) return b;
  const under = channels(b);
  const mixed = channels(a).map((v, i) => Math.round(v * share + under[i] * (1 - share)));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// What is on the screen: the current colours, with what is left of a running
// fade over them.
function visible(colors, layer) {
  const now = snapshot();
  if (!colors || !layer) return now;
  const left = Number(getComputedStyle(layer).opacity);
  return {
    field: mix(colors.field, now.field, left),
    glow: mix(colors.glow, now.glow, left),
    ground: mix(colors.ground, now.ground, left),
    glowOpacity: String(Number(colors.glowOpacity) * left + Number(now.glowOpacity) * (1 - left)),
  };
}

function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Layer({ ref, colors, stars, style }) {
  const c = colors || {
    field: `var(${VARS.field})`,
    glow: `var(${VARS.glow})`,
    ground: `var(${VARS.ground})`,
    glowOpacity: `var(${VARS.glowOpacity})`,
  };
  return (
    <div ref={ref} className="absolute inset-0" style={{ background: c.field, ...style }}>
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
// attributes select. When they change, the previous colours stay on a second layer that
// fades out (one CSS transition, no loop): in three seconds when the living sky moves on,
// in 300 ms when the learner chose another theme. With reduced motion the change is
// immediate. A change during a fade starts a new one from the mix on the screen, so an
// older sky never comes back in full; the layer has a transition only on its way out.
export default function SkyBackdrop() {
  const { phase, weather, dark, theme } = useSky();
  const key = `${phase}|${weather}`;
  const last = useRef(null); // { key, theme, colors }: colors are those of the last fade
  const layer = useRef(null);
  const [fade, setFade] = useState(null); // { colors, ms, out }

  // Runs before the provider writes the new attributes, so this still reads the old sky.
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { ...before, key, theme };
    if (!before || before.key === key) return;
    const colors = reducedMotion() ? null : visible(before.colors, layer.current);
    last.current.colors = colors;
    setFade(colors && { colors, ms: before.theme === theme ? SKY_MS : CHOICE_MS, out: false });
  }, [key, theme]);

  const colors = fade?.colors;
  const ms = fade?.ms;
  const out = fade?.out;
  // Each fade has its own colours object, so a new one starts these again.
  useEffect(() => {
    if (!colors) return undefined;
    const start = requestAnimationFrame(() => setFade((f) => f && { ...f, out: true }));
    const end = setTimeout(() => setFade(null), ms + 100);
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(end);
    };
  }, [colors, ms]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <Layer stars={dark} />
      {fade && (
        <Layer
          ref={layer}
          colors={colors}
          stars={false}
          style={{ opacity: out ? 0 : 1, transition: out ? `opacity ${ms}ms ${EASE[ms]}` : "none" }}
        />
      )}
    </div>
  );
}
