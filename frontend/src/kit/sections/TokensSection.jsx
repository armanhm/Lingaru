import { useTranslation } from "react-i18next";
import tokens from "../../design/tokens.json";
import { scenePicture } from "../../design/scenePictures";
import { sceneColours, skyColours, themeColours } from "../../../scripts/tokens/sky-colours.mjs";
import { PHASES, WEATHERS } from "../kitState";

const SKIES = skyColours(tokens);
const THEME_SKIES = themeColours(tokens);
const SCENES = sceneColours(tokens);
const ROLES = Object.keys(tokens.semantic);
// Written out, so Tailwind sees every class.
const TYPE = [
  ["display", "text-display"],
  ["h1", "text-h1"],
  ["h2", "text-h2"],
  ["h3", "text-h3"],
  ["h4", "text-h4"],
  ["body-lg", "text-body-lg"],
  ["body", "text-body"],
  ["small", "text-small"],
  ["caption", "text-caption"],
  ["eyebrow", "text-eyebrow uppercase"],
];
const RADII = [
  ["sm", "rounded-sm"],
  ["md", "rounded-md"],
  ["lg", "rounded-lg"],
  ["xl", "rounded-xl"],
  ["2xl", "rounded-2xl"],
  ["3xl", "rounded-3xl"],
  ["panel", "rounded-panel"],
  ["full", "rounded-full"],
];

function Subhead({ children }) {
  return <h3 className="m-0 mb-3 mt-8 text-h4 text-fg first:mt-0">{children}</h3>;
}

// A small sky as SkyBackdrop draws it: the field, the blurred glow, the ground.
function SkySwatch({ sky, label }) {
  return (
    <figure className="m-0 flex flex-col gap-1">
      <div className="relative h-20 overflow-hidden rounded-lg ring-1 ring-line" style={{ background: sky.field }}>
        <div
          className="absolute left-1/2 top-[-30%] h-[80%] w-[90%] -translate-x-1/2 rounded-full"
          style={{ background: sky.glow, filter: "blur(14px)", opacity: sky.glowOpacity }}
        />
        <div className="absolute inset-x-0 bottom-0 h-[22%]" style={{ background: sky.ground }} />
      </div>
      <figcaption className="text-caption text-fg-2">{label}</figcaption>
    </figure>
  );
}

// A painted picture as the app shows it: whole beside its soft version.
function SceneSwatch({ scene, label }) {
  return (
    <figure data-scene-swatch={scene.id} className="m-0 flex flex-col gap-1">
      <div className="flex h-32 overflow-hidden rounded-lg ring-1 ring-line" style={{ background: scene.field }}>
        <img src={scenePicture(scene.id).wide} alt="" loading="lazy" decoding="async" className="h-full min-w-0 flex-2 object-cover object-bottom" />
        <div className="flex-1 bg-cover bg-bottom" style={{ backgroundImage: `var(--scene-soft-${scene.id})` }} />
      </div>
      <figcaption className="text-caption text-fg-2">{label}</figcaption>
    </figure>
  );
}

/** The tokens: every sky, the themes of one colour, the painted themes, the colour roles, the type scale in Onest, the radii. */
export function TokensSection() {
  const { t } = useTranslation();
  return (
    <div className="glass rounded-panel p-6">
      <Subhead>{t("kit.tokens.skies")}</Subhead>
      <div className="flex flex-col gap-4">
        {PHASES.map((phase) => (
          <div key={phase} className="grid grid-cols-[6rem_1fr] items-start gap-3">
            <p className="m-0 pt-7 text-small font-medium text-fg">{t(`kit.phases.${phase}`)}</p>
            <div className="grid grid-cols-6 gap-2">
              {WEATHERS.map((weather) => (
                <SkySwatch
                  key={weather}
                  sky={SKIES.find((s) => s.phase === phase && s.weather === weather)}
                  label={t(`today.conditions.${weather}`)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <Subhead>{t("kit.tokens.themes")}</Subhead>
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <div className="col-start-2 grid grid-cols-7 gap-2">
          {THEME_SKIES.map((sky) => (
            <SkySwatch key={sky.theme} sky={sky} label={t(`settings.sky.themes.${sky.theme}`)} />
          ))}
        </div>
      </div>

      <Subhead>{t("kit.tokens.scenes")}</Subhead>
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <div className="col-start-2 grid grid-cols-2 gap-2 xl:grid-cols-4">
          {SCENES.map((scene) => (
            <SceneSwatch
              key={scene.id}
              scene={scene}
              label={t(scene.time === "night" ? "kit.tokens.sceneNight" : "kit.tokens.sceneDay", {
                name: t(`settings.sky.themes.${scene.scene}`),
              })}
            />
          ))}
        </div>
      </div>

      <Subhead>{t("kit.tokens.colours")}</Subhead>
      <ul role="list" className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4 lg:grid-cols-6">
        {ROLES.map((role) => (
          <li key={role} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-9 shrink-0 rounded-md ring-1 ring-line"
              style={{ background: `var(--color-${role})` }}
            />
            <code className="text-caption text-fg-2">{role}</code>
          </li>
        ))}
      </ul>

      <Subhead>{t("kit.tokens.type")}</Subhead>
      <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
        {TYPE.map(([name, className]) => (
          <li key={name} className="grid grid-cols-[6rem_1fr] items-baseline gap-3">
            <code className="text-caption text-fg-3">{name}</code>
            <span lang="fr" className={`${className} text-fg`}>Une bibliothèque ouverte la nuit</span>
          </li>
        ))}
      </ul>

      <Subhead>{t("kit.tokens.radii")}</Subhead>
      <ul role="list" className="m-0 flex list-none flex-wrap gap-4 p-0">
        {RADII.map(([name, className]) => (
          <li key={name} className="flex flex-col items-center gap-1">
            <span aria-hidden="true" className={`${className} block size-16 bg-accent/20 ring-1 ring-accent`} />
            <code className="text-caption text-fg-2">{name}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
