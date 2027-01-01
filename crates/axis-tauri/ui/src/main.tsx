import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { SelectDropdowns } from "./components/ui/SelectDropdowns";
import { applyDensity, applyTheme, loadDensity, loadTheme } from "./lib/theme";
import "./styles";

// Apply the saved theme and density before first paint so there is no flash or reflow.
applyTheme(loadTheme());
applyDensity(loadDensity());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <SelectDropdowns />
  </StrictMode>,
);
