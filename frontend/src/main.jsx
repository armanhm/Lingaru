import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import "./i18n";
import { initSentry } from "./sentry";
import { installPreloadRecovery } from "./lib/preloadRecovery";
import { applyInitialSky } from "./contexts/SkyContext";

applyInitialSky();
initSentry();
installPreloadRecovery();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
