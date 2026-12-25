import "@fontsource-variable/onest";
import { continueRender, delayRender } from "remotion";
import { FONT } from "../theme.mjs";

// No frame is drawn before Onest is ready, so a picture never shows a fallback font.
const waiting = delayRender("Loading Onest");
document.fonts.load(`600 48px "${FONT}"`, "É œ « \u2019 Aa").then((faces) => {
  if (faces.length === 0) throw new Error("Onest did not load");
  continueRender(waiting);
});
