/**
 * TypeEase AI - Floating assistant popup entry point (Stage 4).
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "./index.css";
import { PopupApp } from "./PopupApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
