/** Standalone sandbox preload: no shared runtime imports or general IPC capability. */
import { contextBridge, ipcRenderer } from "electron";
import type { PttAPI, PttState } from "../shared/voice-ptt";
const api: PttAPI = {
  state: () => ipcRenderer.invoke("voice-ptt:state"),
  report: (event) => ipcRenderer.invoke("voice-ptt:report", event),
  lock: (session) => ipcRenderer.invoke("voice-ptt:lock", session),
  stop: (session) => ipcRenderer.invoke("voice-ptt:stop", session),
  cancel: (session) => ipcRenderer.invoke("voice-ptt:cancel", session),
  recover: (action) => ipcRenderer.invoke("voice-ptt:recover", action),
  reveal: (session) => ipcRenderer.invoke("voice-ptt:reveal", session),
  copy: (session, original) => ipcRenderer.invoke(original ? "voice-ptt:copy-original" : "voice-ptt:copy", session),
  onState: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, state: PttState) => cb(state);
    ipcRenderer.on("voice-ptt:state", handler);
    return () => ipcRenderer.removeListener("voice-ptt:state", handler);
  },
};
contextBridge.exposeInMainWorld("typeEaseVoice", api);
