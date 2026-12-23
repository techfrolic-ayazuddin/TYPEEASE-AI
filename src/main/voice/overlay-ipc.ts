import { ipcMain, type BrowserWindow } from "electron";
import { IpcChannels } from "../../shared/types/channels";
import { recoveryAction } from "../../shared/recovery";
import { overlayState, PttEventSchema } from "../../shared/voice-ptt";
import type { PttController } from "./ptt-controller";
/** Overlay has a distinct top-frame allowlist and never shares the manual-window authority. */
export function bindVoiceOverlay(
  window: BrowserWindow,
  url: string,
  controller: Pick<PttController, "lock" | "recover" | "state" | "copy" | "cancel" | "report" | "stop" | "reveal">,
  quitting: () => boolean,
): void {
  for (const channel of [
    IpcChannels.PTT_STATE,
    IpcChannels.PTT_RECOVER,
    IpcChannels.PTT_REPORT,
    IpcChannels.PTT_COPY,
    IpcChannels.PTT_COPY_ORIGINAL,
    IpcChannels.PTT_REVEAL,
    IpcChannels.PTT_LOCK,
    IpcChannels.PTT_STOP,
    IpcChannels.PTT_CANCEL,
  ]) {
    ipcMain.handle(channel, (event, payload: unknown) => {
      if (
        quitting() ||
        window.isDestroyed() ||
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== url
      )
        throw new Error("Voice IPC rejected");
      if (channel === IpcChannels.PTT_RECOVER) {
        const action = recoveryAction.parse(payload);
        if (controller.state.session !== action.session) throw new Error("Voice IPC rejected");
        return controller.recover(action);
      }
      if (channel === IpcChannels.PTT_REPORT) return controller.report(PttEventSchema.parse(payload));
      if (channel === IpcChannels.PTT_STATE) {
        if (payload !== undefined) throw new Error("Voice IPC rejected");
        return overlayState(controller.state);
      }
      if (typeof payload !== "string" || !payload || payload !== controller.state.session)
        throw new Error("Voice IPC rejected");
      if (channel === IpcChannels.PTT_LOCK) return controller.lock(payload);
      if (channel === IpcChannels.PTT_STOP) return controller.stop(payload);
      if (channel === IpcChannels.PTT_REVEAL) return controller.reveal();
      if (channel === IpcChannels.PTT_COPY_ORIGINAL) return controller.copy(true);
      if (channel === IpcChannels.PTT_COPY) return controller.copy();
      if (controller.state.phase === "improving") return controller.cancel(true, "Formatting cancelled.", "overlay-cancel");
      return controller.cancel(false, "", "overlay-cancel");
    });
  }
}
