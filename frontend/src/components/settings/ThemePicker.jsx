import { useId } from "react";
import { useTranslation } from "react-i18next";
import { SCENE_TIMES } from "../../design/scenePictures";
import { THEMES } from "../../design/themes";
import { Segmented } from "../patterns/settings";
import { cx } from "../ui";

// A theme's sky with a panel on it: a line of text and one in the accent. The
// living sky is four hours of its day side by side, with no room for a panel, and
// a painted theme its day beside its night: the soft pictures, which are in the
// CSS, so that Settings asks for no file. It is a picture of colours, so it keeps
// them when the system forces its own.
function Preview({ skies }) {
  return (
    <span
      aria-hidden="true"
      data-theme-preview=""
      className="flex h-16 overflow-hidden rounded-lg forced-color-adjust-none"
    >
      {skies.map(({ picture, field, glow, ground, panel, ink, accent }) => (
        <span
          key={field}
          data-theme-sky=""
          className="flex min-w-0 flex-1 items-end justify-center bg-cover bg-bottom px-[10%]"
          style={{
            backgroundColor: field,
            backgroundImage: picture
              ? `var(--scene-soft-${picture})`
              : `radial-gradient(75% 65% at 50% 0%, ${glow} 40%, transparent), ` +
                `radial-gradient(95% 45% at 50% 100%, ${ground} 45%, transparent)`,
          }}
        >
          {skies.length === 1 && (
            <span
              className="flex h-9 w-full max-w-24 flex-col justify-center gap-1.5 rounded-t-md px-[12%]"
              style={{ backgroundColor: panel }}
            >
              <span className="block h-1 w-full rounded-full" style={{ backgroundColor: ink }} />
              <span className="block h-1.5 w-1/2 rounded-full" style={{ backgroundColor: accent }} />
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

function ThemeCard({ theme, name, hint, group, checked, onChange }) {
  const id = useId();
  return (
    <label
      className={cx(
        "flex min-w-0 cursor-pointer flex-col gap-2 rounded-2xl border-2 p-1.5 pb-2.5 text-small text-fg",
        "transition-colors duration-150 ease-out motion-reduce:transition-none",
        "has-focus-visible:ring-2 has-focus-visible:ring-accent has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-canvas",
        checked ? "border-accent bg-card" : "border-line hover:border-line-strong",
      )}
    >
      <Preview skies={theme.skies} />
      <span className="flex min-w-0 items-start gap-2 px-1">
        <input
          type="radio"
          name={group}
          value={theme.id}
          checked={checked}
          onChange={() => onChange(theme.id)}
          aria-labelledby={`${id}-name`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="mt-0.5 size-4 shrink-0 accent-accent focus:outline-hidden dark:scheme-dark"
        />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span id={`${id}-name`} className={cx("block", checked && "font-semibold")}>{name}</span>
          {hint && <span id={`${id}-hint`} className="block text-fg-2">{hint}</span>}
        </span>
      </span>
    </label>
  );
}

/*
 * The choice of theme (design/themes.js): one radio group of native radios, so
 * the arrow keys run through all of it, in four parts: the living sky, the
 * light themes, the dark ones and the painted ones. Each card shows the theme's
 * own colours and its name; the chosen one has its radio filled, its name in bold
 * and an edge. The columns follow the width and the text size, down to one.
 * While a painted theme is chosen, a second choice stands under them: whether its
 * picture follows the clock or stays on the day or on the night.
 */
const GROUPS = [
  ["light", (theme) => theme.mode === "light"],
  ["dark", (theme) => theme.mode === "dark"],
  ["painted", (theme) => theme.scene],
];

export function ThemePicker({ value, onChange, sceneTime, onSceneTimeChange }) {
  const { t } = useTranslation();
  const id = useId();
  const card = (theme, hint) => (
    <ThemeCard
      key={theme.id}
      theme={theme}
      name={t(`settings.sky.themes.${theme.id}`)}
      hint={hint}
      group={id}
      checked={theme.id === value}
      onChange={onChange}
    />
  );
  const painted = THEMES.some((theme) => theme.scene && theme.id === value);
  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label={t("settings.sky.title")} className="flex flex-col gap-4">
        {THEMES.filter((theme) => !theme.mode && !theme.scene).map((theme) => card(theme, t("settings.sky.followHint")))}
        {GROUPS.map(([group, belongs]) => (
          <div key={group} role="group" aria-labelledby={`${id}-${group}`}>
            <p id={`${id}-${group}`} className="m-0 mb-2 text-small font-medium text-fg-2">
              {t(`settings.sky.groups.${group}`)}
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,7.25rem),1fr))] gap-2">
              {THEMES.filter(belongs).map((theme) => card(theme))}
            </div>
          </div>
        ))}
      </div>
      {painted && (
        <div>
          <p className="m-0 mb-2 text-small font-medium text-fg-2">{t("settings.sky.sceneTime.title")}</p>
          <Segmented
            label={t("settings.sky.sceneTime.title")}
            options={SCENE_TIMES.map((time) => ({ value: time, label: t(`settings.sky.sceneTime.${time}`) }))}
            value={sceneTime}
            onChange={onSceneTimeChange}
          />
        </div>
      )}
    </div>
  );
}

export default ThemePicker;
