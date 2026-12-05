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
      error: String(event.message).slice(0, 300),
      source: event.filename?.split("/").pop() ?? null,
      line: event.lineno,
    },
  });
});
window.addEventListener("unhandledrejection", (event) => {
  void window.electronAPI?.log.write({
    level: "error",
    message: "Unhandled renderer promise rejection",
    meta: { reason: String(event.reason).slice(0, 300) },
  });
});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("TypeEase AI: #root element missing from index.html");

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
