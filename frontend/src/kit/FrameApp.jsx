import { useEffect, useMemo, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { useTranslation } from "react-i18next";
import App from "../App";
import { READY_MESSAGE, STATE_MESSAGE, cleanState } from "./kitState";

/*
 * What runs inside a frame: the real app, at one route in a MemoryRouter,
 * with the sky pinned to the control bar's choice and the language it picked.
 */
export default function FrameApp({ route, initial }) {
  const { i18n } = useTranslation();
  const [state, setState] = useState(initial);

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== window.parent || event.data?.type !== STATE_MESSAGE) return;
      setState(cleanState(event.data.state));
    };
    window.addEventListener("message", onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: READY_MESSAGE }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (i18n.language !== state.lang) i18n.changeLanguage(state.lang);
  }, [i18n, state.lang]);

  const { phase, weather, theme } = state;
  const sky = useMemo(() => ({ phase, weather, theme }), [phase, weather, theme]);
  return (
    <MemoryRouter initialEntries={[route]}>
      <App sky={sky} />
    </MemoryRouter>
  );
}
