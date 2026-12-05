/// <reference types="vite/client" />
import type { ElectronAPI, SelectionButtonAPI } from "./shared/types/ipc";
import type { PopupAction, PopupState } from "./shared/popup/types";

declare global {
  interface Window {
    electronAPI: ElectronAPI;
    typeEaseButton: SelectionButtonAPI;
    typeEasePopup: {
      onState: (callback: (state: PopupState) => void) => () => void;
      send: (action: PopupAction) => void;
    };
  }
}
