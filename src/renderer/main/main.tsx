/**
 * TypeEase AI - Renderer entry point.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "./index.css";
import App from "./App";

// Report renderer failures to the main-process log (no user text is included).
window.addEventListener("error", (event) => {
  void window.electronAPI?.log.write({
    level: "error",
    message: "Unhandled renderer error",
    meta: {
      line: event.lineno,
    },
  });
});
window.addEventListener("unhandledrejection", () => {
  void window.electronAPI?.log.write({
    level: "error",
    message: "Unhandled renderer promise rejection",
  });
});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("TypeEase AI: #root element missing from index.html");

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
