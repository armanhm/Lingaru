import { useTranslation } from "react-i18next";
import { cx } from "../components/ui";
import { LANGUAGES, PHASES, THEMES, WEATHERS } from "./kitState";

// One group of choices as radio chips; the legend names the group.
function Choice({ name, legend, value, options, onChange }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-0.5 border-0 p-0 lg:shrink-0 lg:flex-nowrap">
      <legend className="float-left mr-1.5 whitespace-nowrap text-caption font-medium text-fg-2">{legend}</legend>
      {options.map(({ key, label, lang, title }) => (
        <label key={key} className="relative">
          <input
            type="radio"
            name={`kit-${name}`}
            value={key}
            checked={value === key}
            onChange={() => onChange(key)}
            aria-label={title}
            className="peer absolute inset-0 m-0 cursor-pointer opacity-0"
          />
          <span
            lang={lang}
            className={cx(
              "flex min-h-9 items-center whitespace-nowrap rounded-full px-2 text-small",
              "transition-colors duration-150 ease-out motion-reduce:transition-none",
              "peer-focus-visible:ring-2 peer-focus-visible:ring-accent",
              value === key ? "bg-accent text-on-accent" : "text-fg hover:bg-(--glass-fill)",
            )}
          >
            {label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

const AUTONYMS = { en: "English", fr: "Français" };
// Short chips keep the bar on one line; the full name is the accessible name.
const SHORT = { en: "EN", fr: "FR" };

/*
 * The board's controls: the time of day and the weather (the sky the frames
 * draw), the theme as Settings offers it, and the app language. Every frame
 * follows them. On wide screens the four groups stay on one line (scrolling
 * sideways if the window is narrower than the controls).
 */
export default function ControlBar({ state, onChange }) {
  const { t } = useTranslation();
  const set = (key) => (value) => onChange({ ...state, [key]: value });
  return (
    <div className="glass-sheet sticky top-3 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel px-4 py-3 lg:flex-nowrap lg:overflow-x-auto">
      <Choice
        name="phase"
        legend={t("kit.controls.phase")}
        value={state.phase}
        options={PHASES.map((key) => ({ key, label: t(`kit.phases.${key}`) }))}
        onChange={set("phase")}
      />
      <Choice
        name="weather"
        legend={t("kit.controls.weather")}
        value={state.weather}
        options={WEATHERS.map((key) => ({ key, label: t(`today.conditions.${key}`) }))}
        onChange={set("weather")}
      />
      <Choice
        name="theme"
        legend={t("kit.controls.theme")}
        value={state.theme}
        options={THEMES.map((key) => ({
          key,
          label: key === "sky" ? t("settings.sky.follow") : t(`kit.phases.${key}`),
          title: t(`settings.sky.${key === "sky" ? "follow" : key}`),
        }))}
        onChange={set("theme")}
      />
      <Choice
        name="lang"
        legend={t("kit.controls.language")}
        value={state.lang}
        options={LANGUAGES.map((key) => ({ key, label: SHORT[key], title: AUTONYMS[key], lang: key }))}
        onChange={set("lang")}
      />
    </div>
  );
}
