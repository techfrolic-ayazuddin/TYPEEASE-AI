/** Standalone sandbox preload: no shared runtime imports or general IPC capability. */
import { contextBridge, ipcRenderer } from "electron";
import type { PttAPI, PttState } from "../shared/voice-ptt";
const api: PttAPI = {
  state: () => ipcRenderer.invoke("voice-ptt:state"),
  report: (event) => ipcRenderer.invoke("voice-ptt:report", event),
  cancel: () => ipcRenderer.invoke("voice-ptt:cancel"),
  copy: () => ipcRenderer.invoke("voice-ptt:copy"),
  onState: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, state: PttState) => cb(state);
    ipcRenderer.on("voice-ptt:state", handler);
    return () => ipcRenderer.removeListener("voice-ptt:state", handler);
  },
};
contextBridge.exposeInMainWorld("typeEaseVoice", api);
