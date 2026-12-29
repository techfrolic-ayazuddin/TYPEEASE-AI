/**
 * TypeEase AI - IPC for Sign in with ChatGPT. The window asks for actions and receives a ChatGptState, nothing else.
 *
 * `handle` comes from src/main/ipc.ts, which refuses every sender except the main window's own page and every call
 * while the app is closing.
 */
import { z } from "zod";
import { CHATGPT_OFF, type ChatGptState } from "../../shared/chatgpt";
import { IpcChannels } from "../../shared/types/channels";
import type { ChatGptAccount } from "./account";

type Handle = (channel: string, handler: (event: unknown, payload: unknown) => Promise<ChatGptState> | ChatGptState) => void;

export interface ChatGptWindow {
  /** The user is looking at the window and can have pressed the button. */
  inFront(): boolean;
  send(channel: string, state: ChatGptState): void;
}

const Nothing = z.undefined();
const AttemptId = z.uuid();

export function bindChatGptIpc(
  handle: Handle,
  window: ChatGptWindow,
  account: ChatGptAccount | null,
  locked = false,
): void {
  handle(IpcChannels.CHATGPT_GET_STATE, (_event, payload) => {
    Nothing.parse(payload);
    return account?.state ?? (locked ? { ...CHATGPT_OFF, routesLocked: true } : CHATGPT_OFF);
  });
  // Switched off: the other channels do not exist at all.
  if (!account) return;

  const action = (channel: string, run: () => Promise<ChatGptState>, needsUser = false) =>
    handle(channel, (_event, payload) => {
      Nothing.parse(payload);
      if (needsUser && !window.inFront()) throw new Error("Open TypeEase AI first.");
      return run();
    });
  action(IpcChannels.CHATGPT_CONNECT, () => account.connect(), true);
  action(IpcChannels.CHATGPT_REFRESH, () => account.refresh());
  action(IpcChannels.CHATGPT_DISCONNECT, () => account.disconnect(), true);
  action(IpcChannels.CHATGPT_FORGET, () => account.forget(), true);
  handle(IpcChannels.CHATGPT_CANCEL, (_event, payload) => account.cancel(AttemptId.parse(payload)));
  account.onState((state) => window.send(IpcChannels.CHATGPT_STATE_CHANGED, state));
}
