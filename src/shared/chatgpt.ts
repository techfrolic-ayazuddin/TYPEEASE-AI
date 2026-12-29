/**
 * TypeEase AI - Sign in with ChatGPT: the only facts about the account that may leave the main process.
 *
 * Nothing here can carry a token, an authorization code, the client ID or the host ID. Development only for now;
 * see src/main/chatgpt/flag.ts.
 */

export type ChatGptStatus =
  | "disconnected"
  /** Preparing the sign-in, or checking what the browser returned. */
  | "connecting"
  | "awaiting-browser"
  | "connected"
  /** Signed in, but this account did not allow TypeEase AI to use its ChatGPT plan. */
  | "connected-without-plan"
  | "refreshing"
  /** The access has run out and is not renewed yet. The sign-in is still saved. */
  | "expired"
  /** The saved sign-in can no longer be used. The user has to sign in again. */
  | "reconnection-required"
  | "access-denied"
  /** Signed in and allowed, but ChatGPT refuses or cannot check plan usage at the moment. */
  | "usage-unavailable"
  | "error";

export type ChatGptProblem =
  | "cancelled"
  | "timed-out"
  | "access-denied"
  | "authorization-failed"
  | "browser-failed"
  | "listener-failed"
  | "network"
  | "service-unavailable"
  | "invalid-response"
  | "identity-failed"
  | "clock-wrong"
  | "code-rejected"
  | "registration-incomplete"
  | "client-rejected"
  | "account-mismatch"
  | "encryption-unavailable"
  | "storage-failed"
  | "credentials-unreadable"
  | "session-ended"
  | "not-signed-in"
  | "no-plan-permission"
  | "revocation-unconfirmed"
  | ChatGptUsageProblem;

/** Reported by a writing request (Stage 15K.1C.2), never guessed here. */
export type ChatGptUsageProblem = "not-eligible" | "usage-limit" | "usage-check-failed";

export interface ChatGptState {
  /** False in every public build: the integration is switched off and does nothing. */
  available: boolean;
  routesLocked?: boolean;
  remembered?: boolean;
  status: ChatGptStatus;
  /** Names the running sign-in so that only its own Cancel can stop it. Not an OAuth value. */
  attempt?: string;
  /** From the verified ID token. */
  account?: { email?: string; name?: string };
  /** The account allowed plan usage. This does not promise that usage is available right now. */
  planPermission: boolean;
  problem?: ChatGptProblem;
}

export interface PlanView {
  disabled?: boolean;
  welcome?: boolean;
  missingModel?: boolean;
  version: number;
  models: { slug: string; name: string }[];
  model: string;
  writing: boolean;
  formatting: boolean;
  problem?: import("./ai/errors").AIErrorKind;
}
export type PlanCommand =
  | { type: "state" | "discover" | "usage" | "acknowledge" | "start-writing" | "resume" | "cancel" }
  | { type: "configure"; model: string; writing: boolean; formatting: boolean; version: number }
  | {
      type: "simulate";
      sample: string;
      mode: "improve" | "grammar" | "shorten" | "rewrite" | "professional" | "friendly";
      scenario: "success" | "limit" | "busy" | "incomplete";
    };
export type PlanEvent =
  { type: "state"; state: PlanView } | { type: "delta"; text: string } | { type: "reset" };

export interface ChatGptAPI {
  plan: (command: PlanCommand) => Promise<PlanView>;
  onPlan: (callback: (event: PlanEvent) => void) => () => void;
  getState: () => Promise<ChatGptState>;
  /** Opens the system browser. Resolves when the sign-in has finished, failed or been cancelled. */
  connect: () => Promise<ChatGptState>;
  cancel: (attempt: string) => Promise<ChatGptState>;
  refresh: () => Promise<ChatGptState>;
  /** Sign out: end the session at OpenAI, then delete the tokens on this computer. */
  disconnect: () => Promise<ChatGptState>;
  /** Sign out and also forget which ChatGPT account was used. */
  forget: () => Promise<ChatGptState>;
  onState: (callback: (state: ChatGptState) => void) => () => void;
}

export const CHATGPT_OFF: ChatGptState = { available: false, status: "disconnected", planPermission: false };

const API_KEYS_SAFE = "Your saved API keys are not affected.";

export const CHATGPT_PROBLEM_TEXT: Record<ChatGptProblem, string> = {
  cancelled: "Sign-in was cancelled.",
  "timed-out": "Sign-in was not finished in time. Try again.",
  "access-denied": "You did not allow access in ChatGPT, so nothing was changed.",
  "authorization-failed": "ChatGPT could not finish the sign-in. Try again.",
  "browser-failed":
    "Your browser could not be opened. Check your default browser in Windows, then try again.",
  "listener-failed":
    "TypeEase AI could not wait for the answer from your browser. Security software may be blocking it.",
  network: "OpenAI could not be reached. Check your internet connection, then try again.",
  "service-unavailable": "OpenAI's sign-in service is not available right now. Try again later.",
  "invalid-response": "OpenAI sent an answer that TypeEase AI could not use. Try again.",
  "identity-failed": "The sign-in could not be verified, so it was not used. Try again.",
  "clock-wrong": "The sign-in could not be verified. Check the date and time in Windows, then try again.",
  "code-rejected": "The sign-in expired before it was finished. Try again.",
  "registration-incomplete": "ChatGPT did not finish registering TypeEase AI. Try again.",
  "client-rejected":
    "OpenAI no longer accepts this registration of TypeEase AI. Remove the account here, then sign in again.",
  "account-mismatch":
    "You chose a different ChatGPT account. To change accounts, remove the saved account first, then sign in again.",
  "encryption-unavailable":
    "Windows encryption is not available, so the sign-in cannot be saved safely. TypeEase AI never stores it as plain text.",
  "storage-failed":
    "The sign-in could not be saved on this computer. Free some disk space, then sign in again.",
  "credentials-unreadable": "The saved sign-in cannot be read on this computer. Sign in again.",
  "session-ended": "Your ChatGPT sign-in has ended. Sign in again to use your ChatGPT plan.",
  "not-signed-in": "Sign in with ChatGPT first.",
  "no-plan-permission": "This sign-in does not include permission to use your ChatGPT plan.",
  "revocation-unconfirmed":
    "You are signed out on this computer, but OpenAI did not confirm it. You can also disconnect TypeEase AI in ChatGPT Settings.",
  "not-eligible": "ChatGPT does not allow plan usage in other apps for this account or workspace.",
  "usage-limit": "You have reached a usage limit in ChatGPT. See Usage in ChatGPT Settings.",
  "usage-check-failed": "ChatGPT could not check your plan usage right now. Try again later.",
};

const STATUS_TEXT: Record<ChatGptStatus, string> = {
  disconnected: "Not connected to ChatGPT.",
  connecting: "Connecting to ChatGPT…",
  "awaiting-browser": "Finish signing in with your browser.",
  connected: "Connected to ChatGPT.",
  "connected-without-plan":
    "Signed in, but TypeEase AI has no permission to use your ChatGPT plan. Sign in again to allow it, or use an API key.",
  refreshing: "Renewing the ChatGPT sign-in…",
  expired: "The ChatGPT sign-in needs to be renewed.",
  "reconnection-required": "Sign in with ChatGPT again.",
  "access-denied": "ChatGPT access was not allowed.",
  "usage-unavailable": "Your ChatGPT plan cannot be used right now.",
  error: "The ChatGPT connection has a problem.",
};

/** Plain-language explanation of a state. A problem says more than the status, so it wins. */
export function describeChatGpt(state: ChatGptState): string {
  if (!state.available) return "Sign in with ChatGPT is not available in this version.";
  if (!state.problem) return STATUS_TEXT[state.status];
  const text = CHATGPT_PROBLEM_TEXT[state.problem];
  return state.status === "reconnection-required" || state.status === "error"
    ? `${text} ${API_KEYS_SAFE}`
    : text;
}
