/**
 * TypeEase AI - Preload for the floating selection button window.
 * Exposes only: receive button state, report hover, activate. Nothing else.
 *
 * IMPORTANT: sandboxed preloads must be a single file. Importing runtime code that the main preload
 * also imports (e.g. shared/types/channels.ts) makes Rollup emit a shared chunk that a sandboxed
 * preload cannot load, which breaks BOTH preloads. Channel names are therefore literals here;
 * tests/unit/ipc-contract.test.ts asserts they match IpcChannels.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { SelectionButtonAPI, SelectionButtonState } from "../shared/types/ipc";

export const BUTTON_CHANNELS = {
  state: "selection-button:state",
  activate: "selection-button:activate",
  hover: "selection-button:hover",
  resize: "selection-button:resize",
} as const;

const api: SelectionButtonAPI = {
  onState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: SelectionButtonState) => callback(state);
    ipcRenderer.on(BUTTON_CHANNELS.state, listener);
    return () => {
      ipcRenderer.removeListener(BUTTON_CHANNELS.state, listener);
    };
  },
  activate: () => ipcRenderer.send(BUTTON_CHANNELS.activate),
  setHover: (hovering) => ipcRenderer.send(BUTTON_CHANNELS.hover, hovering === true),
  resize: (width) => ipcRenderer.send(BUTTON_CHANNELS.resize, Number(width)),
};

contextBridge.exposeInMainWorld("typeEaseButton", api);
