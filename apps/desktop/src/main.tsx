import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles.css";
import { initAppearance } from "./lib/theme";
import { initZoom } from "./lib/zoom";
import { initPage } from "./lib/printing";

initAppearance();
initZoom();
initPage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
