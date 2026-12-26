import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { useSky } from "../../contexts/SkyContext";
import { Switch } from "../../components/ui";
import { Segmented, SettingsGroup, SettingsRow } from "../../components/patterns/settings";
import { ThemePicker } from "../../components/settings/ThemePicker";
import { useMenuGlass } from "../../hooks/useMenuGlass";
import { MENU_POSITIONS } from "../../lib/menuPosition";

// Appearance: the theme and the menu. Every choice saves at once. `menu` is
// useMenuPlace.
export default function AppearanceSection({ menu }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { theme, setTheme, sceneTime, setSceneTime } = useSky();
  const [clearGlass, setClearGlass] = useMenuGlass();
  const { menuPosition, handleMenuPosition } = menu;

  return (
    <>
      {/* The choice of theme is a block of its own under the group's title. */}
      <SettingsGroup title={t("settings.sky.title")} description={t("settings.sky.description")}>
        <div className="space-y-3 py-4">
          <ThemePicker
            value={theme}
            onChange={setTheme}
            sceneTime={sceneTime}
            onSceneTimeChange={setSceneTime}
          />
          <p className="m-0 text-small text-fg-2">{t("settings.sky.weatherNote")}</p>
          {!user?.city && <p className="m-0 text-small text-fg-2">{t("settings.sky.addCity")}</p>}
        </div>
      </SettingsGroup>

      {/* Where the menu sits; phones keep it at the bottom. */}
      <SettingsGroup title={t("settings.menu.title")}>
        <SettingsRow
          label={t("settings.menu.position.label")}
          hint={t("settings.menu.position.hint")}
          control={
            <Segmented
              label={t("settings.menu.position.label")}
              options={MENU_POSITIONS.map((value) => ({ value, label: t(`settings.menu.position.${value}`) }))}
              value={menuPosition}
              onChange={handleMenuPosition}
            />
          }
        />
        <SettingsRow
          label={t("settings.menu.clearGlass.label")}
          hint={t("settings.menu.clearGlass.hint")}
          htmlFor="menu-clear-glass"
          control={<Switch id="menu-clear-glass" checked={clearGlass} onCheckedChange={setClearGlass} />}
        />
      </SettingsGroup>
    </>
  );
}
