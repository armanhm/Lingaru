import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSky } from "../../contexts/SkyContext";
import { scenePicture } from "../../design/scenePictures";
import { cx } from "../ui";

// The living sky moves on slowly. A theme the learner chose arrives quickly, and so
// does the other picture of a painted theme, whoever changes it: the text wears its
// colours at once, and must not wait on the old sky.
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
  soft: "--scene-soft",
};

// The colours the page wears now, and the phase of its picture on a painted theme.
function snapshot(phase) {
  const style = getComputedStyle(document.documentElement);
  const read = ([name, variable]) => [name, style.getPropertyValue(variable).trim()];
  return { ...Object.fromEntries(Object.entries(VARS).map(read)), scene: scenePicture(phase) ? phase : null };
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

// One look of the two in a fade that is itself interrupted: the one seen most.
function strongest({ over, ...colors }) {
  return over?.opacity >= 0.5 ? over.colors : colors;
}

// What is on the screen: the current colours, with what is left of a running
// fade over them. Colours are mixed; pictures cannot be, so there what is left
// lies `over` the newer look, one deep, and both fade as one.
function visible(phase, colors, layer) {
  const now = snapshot(phase);
  if (!colors || !layer) return now;
  const left = Number(getComputedStyle(layer).opacity);
  if (now.scene || colors.scene || colors.over) {
    return { ...now, over: { colors: strongest(colors), opacity: left } };
  }
  return {
    field: mix(colors.field, now.field, left),
    glow: mix(colors.glow, now.glow, left),
    ground: mix(colors.ground, now.ground, left),
    glowOpacity: String(Number(colors.glowOpacity) * left + Number(now.glowOpacity) * (1 - left)),
  };
}

function media(query) {
  return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}
const reducedMotion = () => media("(prefers-reduced-motion: reduce)");

// A phone held upright gets the tall picture, any other screen the wide one.
const UPRIGHT = "(max-aspect-ratio: 3/4)";
const fitting = ({ wide, tall }) => (media(UPRIGHT) ? tall : wide);
// The pictures this visit has shown, and when each began to appear. They come back
// in the same frame, as far as they had come.
const loaded = new Map();
const appearingFor = (files) => Math.max(0, Date.now() - loaded.get(fitting(files)));

// The painted picture over its soft version: it appears once it has loaded, and if
// it never does the soft one stays. In an exercise, and until the page has said that
// it is none, index.css hides it, and a new one is then not asked for either, being
// lazy (`loading` stands before the address).
function ScenePicture({ files }) {
  const [known] = useState(() => loaded.has(fitting(files)));
  const [since, setSince] = useState(() => (known ? appearingFor(files) : null));
  const onLoad = () => {
    // Also the other shape, after the screen was turned: that one is there at once.
    if (!loaded.has(fitting(files))) loaded.set(fitting(files), Date.now());
    if (since === null) setSince(0);
  };
  return (
    <picture data-scene-picture="">
      <source media={UPRIGHT} srcSet={files.tall} />
      <img
        alt=""
        loading={known ? "eager" : "lazy"}
        decoding={known ? "sync" : "async"}
        src={files.wide}
        onLoad={onLoad}
        className={cx("absolute inset-0 size-full object-cover object-bottom", since === null ? "opacity-0" : "scene-appear")}
        style={since === null ? undefined : { animationDelay: `${-since}ms` }}
      />
    </picture>
  );
}

// A painted look: the colour, the soft picture, the picture. `live` is the look
// the page wears; one on its way out shows its picture only if it was there.
function Scene({ phase, soft, live }) {
  const files = scenePicture(phase);
  return (
    <>
      <div
        data-scene-soft=""
        className="absolute inset-0 bg-cover bg-bottom"
        style={{ backgroundImage: soft }}
      />
      {(live || loaded.has(fitting(files))) && <ScenePicture key={phase} files={files} />}
    </>
  );
}

function Layer({ ref, scene = null, colors, stars, style }) {
  const c = colors || {
    field: `var(${VARS.field})`,
    glow: `var(${VARS.glow})`,
    ground: `var(${VARS.ground})`,
    glowOpacity: `var(${VARS.glowOpacity})`,
    soft: `var(${VARS.soft})`,
    scene,
  };
  if (c.scene) {
    return (
      <div ref={ref} className="absolute inset-0" style={{ background: c.field, ...style }}>
        <Scene phase={c.scene} soft={c.soft} live={!colors} />
        {c.over && <Leftover {...c.over} />}
      </div>
    );
  }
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
      {c.over && <Leftover {...c.over} />}
    </div>
  );
}

// What was left of the look before, when a fade between pictures was interrupted.
function Leftover({ colors, opacity }) {
  return (
    <div data-left="" className="absolute inset-0" style={{ opacity }}>
      <Layer colors={colors} stars={false} />
    </div>
  );
}

// The sky behind the app. The colours come from the --sky-* variables the provider's
// attributes select. When they change, the previous colours stay on a second layer that
// fades out (one CSS transition, no loop): in three seconds when the living sky moves on,
// in 300 ms when the learner chose another theme. With reduced motion the change is
// immediate. A change during a fade starts a new one from the mix on the screen, so an
// older sky never comes back in full; the layer has a transition only on its way out.
// A painted theme has its picture instead of the glow, the ground and the stars, and
// changes in 300 ms by the clock too.
export default function SkyBackdrop() {
  const { phase, weather, dark, theme } = useSky();
  const key = `${phase}|${weather}`;
  const last = useRef(null); // { key, phase, theme, colors }: colors are those of the last fade
  const layer = useRef(null);
  const [fade, setFade] = useState(null); // { colors, ms, out }

  // Runs before the provider writes the new attributes, so this still reads the old sky.
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { ...before, key, phase, theme };
    if (!before || before.key === key) return;
    const colors = reducedMotion() ? null : visible(before.phase, before.colors, layer.current);
    last.current.colors = colors;
    const living = before.theme === theme && !scenePicture(phase);
    setFade(colors && { colors, ms: living ? SKY_MS : CHOICE_MS, out: false });
  }, [key, phase, theme]);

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
      <Layer scene={scenePicture(phase) ? phase : null} stars={dark} />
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
