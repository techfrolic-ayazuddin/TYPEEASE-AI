/**
 * TypeEase AI - Preload for the floating assistant popup (Stage 4).
 * Exposes only: receive popup state, send a popup action. Main validates every action with Zod.
 *
 * IMPORTANT: sandboxed preloads must be single files; do not import runtime modules shared with other
 * preloads (see src/preload/selection-button.ts). Channel names are literals; a unit test checks them.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { PopupAction, PopupState } from "../shared/popup/types";

export const POPUP_PRELOAD_CHANNELS = {
  state: "popup:state",
  action: "popup:action",
} as const;

export interface PopupAPI {
  onState: (callback: (state: PopupState) => void) => () => void;
  send: (action: PopupAction) => void;
}

const api: PopupAPI = {
  onState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: PopupState) => callback(state);
    ipcRenderer.on(POPUP_PRELOAD_CHANNELS.state, listener);
    ipcRenderer.send("popup:subscribed");
    return () => {
      ipcRenderer.removeListener(POPUP_PRELOAD_CHANNELS.state, listener);
    };
  },
  send: (action) => ipcRenderer.send(POPUP_PRELOAD_CHANNELS.action, action),
};

contextBridge.exposeInMainWorld("typeEasePopup", api);
