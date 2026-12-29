/**
 * TypeEase AI - AI error categories and their user-facing copy (shared by main and the popup).
 * Main maps provider/network failures to a kind (src/main/ai/errors.ts); the popup renders the copy.
 */
export const AI_ERROR_KINDS = [
  "plan-login",
  "plan-permission",
  "plan-account",
  "plan-limit",
  "plan-busy",
  "plan-model",
  "plan-interrupted",
  "plan-incomplete",
  "plan-failed",
  "plan-pending",
  "offline",
  "auth",
  "permission",
  "not-configured",
  "model-access",
  "rate-limit",
  "quota",
  "server",
  "timeout",
  "bad-request",
  "bad-response",
  "capture",
  "cancelled",
  "unknown",
] as const;
export type AIErrorKind = (typeof AI_ERROR_KINDS)[number];

export interface AIErrorCopy {
  title: string;
  message: string;
  /** Show Retry. */
  retry: boolean;
  /** Show Open Settings (Settings → AI). */
  settings: boolean;
}

export const AI_ERROR_COPY: Record<AIErrorKind, AIErrorCopy> = {
  "plan-login": {
    title: "Reconnect ChatGPT",
    message: "Sign in again in AI settings before using your ChatGPT plan.",
    retry: false,
    settings: true,
  },
  "plan-permission": {
    title: "Plan permission required",
    message: "Reconnect in AI settings and allow plan use.",
    retry: false,
    settings: true,
  },
  "plan-account": {
    title: "Plan unavailable",
    message: "This account or workspace does not allow plan use here. Choose another provider manually.",
    retry: false,
    settings: true,
  },
  "plan-limit": {
    title: "ChatGPT usage limit reached",
    message: "Check Usage in ChatGPT Settings. Resume in AI settings when ready.",
    retry: false,
    settings: true,
  },
  "plan-busy": {
    title: "ChatGPT temporarily unavailable",
    message: "Try again later. Your saved sign-in is unchanged.",
    retry: true,
    settings: false,
  },
  "plan-model": {
    title: "Choose a ChatGPT model",
    message: "Refresh models in AI settings and select an available model.",
    retry: false,
    settings: true,
  },
  "plan-interrupted": {
    title: "ChatGPT connection interrupted",
    message: "The answer did not finish. Retry to send a new request.",
    retry: true,
    settings: false,
  },
  "plan-incomplete": {
    title: "Incomplete ChatGPT answer",
    message: "Try a shorter passage. No partial answer was accepted.",
    retry: true,
    settings: false,
  },
  "plan-failed": {
    title: "ChatGPT request failed",
    message: "Check the selected model and action before trying again.",
    retry: false,
    settings: true,
  },
  "plan-pending": {
    title: "ChatGPT is already working",
    message: "Wait for the current request or cancel it first.",
    retry: false,
    settings: true,
  },
  offline: {
    title: "You're offline",
    message: "Check your internet connection. Your selected text is kept.",
    retry: true,
    settings: false,
  },
  auth: {
    title: "API key not accepted",
    message: "Update your {provider} API key in Settings → AI. If the key is right, try again later.",
    retry: true,
    settings: true,
  },
  permission: {
    title: "Request refused",
    message:
      "{provider} accepted your key but refused this request. Check the key's permissions, the model and your region.",
    retry: true,
    settings: true,
  },
  "not-configured": {
    title: "Connect {provider} to start",
    message: "Add your {provider} API key in Settings → AI. Nothing has been sent.",
    retry: false,
    settings: true,
  },
  "model-access": {
    title: "Model not available",
    message: "Your API key can't use the selected model. Choose another model in Settings → AI.",
    retry: false,
    settings: true,
  },
  "rate-limit": {
    title: "Too many requests",
    message: "{provider} is limiting requests for your key. Wait a moment, then try again.",
    retry: true,
    settings: false,
  },
  quota: {
    title: "No credit left",
    message: "Your {provider} account has no credit left for API requests. Check your billing there.",
    retry: false,
    settings: true,
  },
  server: {
    title: "Something went wrong",
    message: "The AI service had a problem. Try again.",
    retry: true,
    settings: false,
  },
  timeout: {
    title: "Taking too long",
    message: "The AI service did not answer in time. Trying again sends a new request.",
    retry: true,
    settings: false,
  },
  "bad-request": {
    title: "Something went wrong",
    message: "The request was not accepted by the AI service.",
    retry: true,
    settings: false,
  },
  "bad-response": {
    title: "Something went wrong",
    message: "The AI returned an unusable answer. Try again.",
    retry: true,
    settings: false,
  },
  capture: {
    title: "Your text could not be read",
    message: "Select the text again and click Improve.",
    retry: true,
    settings: false,
  },
  cancelled: {
    title: "Request cancelled",
    message: "Nothing was changed. {provider} may still count a request it already received.",
    retry: true,
    settings: false,
  },
  unknown: {
    title: "Something went wrong",
    message: "Try again in a moment.",
    retry: true,
    settings: false,
  },
};

/**
 * Resolve the copy for an error, substituting the active provider's display name into any `{provider}`
 * placeholder. This keeps messages honest in a multi-provider setup: an OpenRouter auth failure reads
 * "Update your OpenRouter API key", not "OpenAI". When the provider name is unknown, a neutral phrase is
 * used. This never contains a key, selected text or generated text.
 */
export function resolveAiErrorCopy(kind: AIErrorKind, providerName?: string | null): AIErrorCopy {
  const base = AI_ERROR_COPY[kind];
  const name = providerName && providerName.trim() ? providerName.trim() : "AI provider";
  return {
    ...base,
    title: base.title.replaceAll("{provider}", name),
    message: base.message.replaceAll("{provider}", name),
  };
}

/** Shown with a result when the script guard could not confirm the language after one retry. */
export const LANGUAGE_WARNING = "Language may have changed";
