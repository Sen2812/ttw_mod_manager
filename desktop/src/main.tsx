import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { initUiFont } from "./ui-font";
import { initUiScale } from "./ui-scale";
import { initUiTheme } from "./ui-theme";
import "./fonts.css";
import "./themes.css";
import "./index.css";

initUiTheme();
initUiFont();
initUiScale();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
