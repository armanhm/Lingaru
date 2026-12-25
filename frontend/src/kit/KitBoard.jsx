import { useEffect, useMemo, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AuthProvider } from "../contexts/AuthContext";
import { SkyProvider } from "../contexts/SkyContext";
import { ToastProvider } from "../contexts/ToastContext";
import SkyBackdrop from "../components/sky/SkyBackdrop";
import Surface from "../components/shell/Surface";
import ControlBar from "./ControlBar";
import { Frame } from "./Frame";
import { DEFAULT_STATE, PATTERN_SCREENS, PLACE_SCREENS, SCREENS, SIZES } from "./kitState";
import { TokensSection } from "./sections/TokensSection";
import { ComponentsSection } from "./sections/ComponentsSection";
import { PatternPiecesSection } from "./sections/GalleryPatterns";

// Frames are drawn at this share of their real size.
const SCALE = 0.6;

function Section({ id, title, intro, children }) {
  return (
    <section aria-labelledby={id} className="mt-10 scroll-mt-36">
      <h2 id={id} className="m-0 text-h2 text-fg">{title}</h2>
      <p className="m-0 mb-4 mt-1 max-w-[70ch] text-body text-fg-2">{intro}</p>
      {children}
    </section>
  );
}

function ScreenFrames({ screen, state }) {
  const { t } = useTranslation();
  const name = t(`kit.screens.${screen.id}`);
  return (
    <div>
      <h3 className="m-0 mb-3 text-h4 text-fg">
        {name} <span className="text-small font-normal text-fg-2">{screen.route}</span>
      </h3>
      <div className="flex flex-wrap items-start gap-6">
        {SIZES.map((size) => (
          <Frame
            key={size.key}
            screen={screen}
            size={size}
            state={state}
            scale={SCALE}
            title={t(`kit.sizes.${size.key}`, { name, width: size.width })}
          />
        ))}
      </div>
    </div>
  );
}

function Screens({ state }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8">
      {SCREENS.map((screen) => (
        <ScreenFrames key={screen.id} screen={screen} state={state} />
      ))}
      <div role="group" aria-labelledby="kit-patterns" className="flex flex-col gap-8">
        <div>
          <h3 id="kit-patterns" className="m-0 text-h3 text-fg">{t("kit.sections.patterns")}</h3>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-fg-2">{t("kit.sections.patternsIntro")}</p>
        </div>
        {PATTERN_SCREENS.map((screen) => (
          <ScreenFrames key={screen.id} screen={screen} state={state} />
        ))}
      </div>
      <div role="group" aria-labelledby="kit-places" className="flex flex-col gap-8">
        <div>
          <h3 id="kit-places" className="m-0 text-h3 text-fg">{t("kit.sections.places")}</h3>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-fg-2">{t("kit.sections.placesIntro")}</p>
        </div>
        {PLACE_SCREENS.map((screen) => (
          <ScreenFrames key={screen.id} screen={screen} state={state} />
        ))}
      </div>
    </div>
  );
}

/*
 * The UI kit: a board of the real tokens, components and screens with
 * made-up data and no backend (npm run kit, npm run kit:build). The control
 * bar drives the sky and the language here and in every frame.
 */
export default function KitBoard() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState(DEFAULT_STATE);

  useEffect(() => {
    if (i18n.language !== state.lang) i18n.changeLanguage(state.lang);
    document.documentElement.setAttribute("lang", state.lang);
  }, [i18n, state.lang]);

  const { phase, weather, theme } = state;
  const sky = useMemo(() => ({ phase, weather, theme }), [phase, weather, theme]);

  return (
    <MemoryRouter>
      <AuthProvider>
        <SkyProvider override={sky}>
          <ToastProvider>
            <SkyBackdrop />
            <Surface sky>
              <div data-ui-kit="" className="mx-auto max-w-[1600px] px-6 pb-24 pt-3">
                <ControlBar state={state} onChange={setState} />
                <header className="mt-8">
                  <h1 className="m-0 text-h1 text-fg">{t("kit.title")}</h1>
                  <p className="m-0 mt-1 max-w-[70ch] text-body text-fg-2">{t("kit.intro")}</p>
                </header>
                <Section id="kit-tokens" title={t("kit.sections.tokens")} intro={t("kit.sections.tokensIntro")}>
                  <TokensSection />
                </Section>
                <Section id="kit-components" title={t("kit.sections.components")} intro={t("kit.sections.componentsIntro")}>
                  <ComponentsSection />
                </Section>
                <Section id="kit-pieces" title={t("kit.sections.pieces")} intro={t("kit.sections.piecesIntro")}>
                  <PatternPiecesSection />
                </Section>
                <Section id="kit-screens" title={t("kit.sections.screens")} intro={t("kit.sections.screensIntro")}>
                  <Screens state={state} />
                </Section>
              </div>
            </Surface>
          </ToastProvider>
        </SkyProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}
