import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import i18n from "../i18n";
import { setApiMode, setLearner } from "./fakeClient";
import { readFrameParams } from "./kitState";
import { setKitHistory, setKitMode, setKitPreferences } from "./fixtures/users";

// One page, two roles: the board, or (with ?frame=<route>) one screen inside
// a frame on the board, signed in as its fixture learner. Each loads only its
// own code, so the frames do not carry the board and the board not the app.
async function start() {
  const frame = readFrameParams(window.location.search);
  let page;
  if (frame) {
    setLearner(frame.learner);
    setApiMode(frame.api);
    if (frame.menu) setKitPreferences({ menu_position: frame.menu });
    if (frame.mode) setKitMode(frame.mode);
    if (frame.history) setKitHistory(frame.history);
    i18n.changeLanguage(frame.state.lang);
    const { default: FrameApp } = await import("./FrameApp");
    page = <FrameApp route={frame.route} initial={frame.state} />;
  } else {
    const { default: KitBoard } = await import("./KitBoard");
    page = <KitBoard />;
  }
  ReactDOM.createRoot(document.getElementById("root")).render(<React.StrictMode>{page}</React.StrictMode>);
}

start();
