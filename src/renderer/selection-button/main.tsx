/**
 * TypeEase AI - Floating selection button entry point.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./index.css";
import { SelectionButton } from "./SelectionButton";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SelectionButton />
  </StrictMode>,
);
