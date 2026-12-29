/**
 * TypeEase AI - Connects the ChatGPT account to Electron. Loaded only when the development switch is on.
 */
import { PlanPreferences } from "../ai/plan-preferences";
import { app, net, safeStorage, shell } from "electron";
import Store from "electron-store";
import { logger } from "../utils/logging";
import { ChatGptAccount } from "./account";
import { CredentialVault, type VaultFile, type VaultPersistence } from "./credential-vault";
import { OAuthClient } from "./oauth-client";
import { ChatGptWriting } from "./writing";
import { PlanPanel } from "./plan-panel";
import { OPENAI_AUTH } from "./protocol";

/** Its own file in the user-data folder, next to `secrets.json` but never mixed with it. Replaced atomically. */
function vaultPersistence(): VaultPersistence {
  const store = new Store<Partial<VaultFile>>({ name: "chatgpt-account", clearInvalidConfig: true });
  return {
    read: () => (store.size ? store.store : null),
    write: (file) => {
      store.store = file ?? {};
    },
  };
}

/** The app calls this without arguments. tests/electron/chatgpt-account-check.ts passes a local stand-in. */
export function createChatGptAccount(
  endpoints = OPENAI_AUTH,
  openBrowser = (url: string) => shell.openExternal(url),
): ChatGptAccount {
  return new ChatGptAccount({
    vault: new CredentialVault(safeStorage, vaultPersistence()),
    oauth: new OAuthClient((url, init) => net.fetch(url, init), endpoints),
    openBrowser,
    log: (event, problem) => logger.info("ChatGPT account", { event, ...(problem ? { problem } : {}) }),
  });
}

export function createDevelopmentPlan(close: () => void) {
  const account = createChatGptAccount();
  const plan: ChatGptWriting = new ChatGptWriting(
    account,
    (url, init) => net.fetch(url, init),
    (clear) => {
      panel.update(clear);
      if (clear) close();
    },
    30000,
    new PlanPreferences(app.getPath("userData")),
    () => account.planReference,
  );
  const panel = new PlanPanel(plan);
  account.onState((state) => plan.syncAccount(state));
  plan.syncAccount(account.state);
  return { account, plan, panel };
}
