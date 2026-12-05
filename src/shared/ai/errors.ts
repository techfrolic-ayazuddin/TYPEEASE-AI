/**
 * TypeEase AI - AI error categories and their user-facing copy (shared by main and the popup).
 * Main maps provider/network failures to a kind (src/main/ai/errors.ts); the popup renders the copy.
 */
export const AI_ERROR_KINDS = [
  "offline",
  "auth",
  "not-configured",
  "model-access",
  "rate-limit",
  "quota",
  "server",
  "timeout",
  "bad-request",
  "bad-response",
  "capture",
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
  offline: {
    title: "You're offline",
    message: "Check your internet connection. Your selected text is kept.",
    retry: true,
    settings: false,
  },
  auth: {
    title: "API key invalid or expired",
    message: "Update your {provider} API key in Settings → AI.",
    retry: false,
    settings: true,
  },
  "not-configured": {
    title: "Connect {provider} to start",
    message: "Add your {provider} API key in Settings → AI. Text is sent only when you click Improve.",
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
    title: "Rate limit reached",
    message: "{provider} is limiting requests for your key. Try again shortly.",
    retry: true,
    settings: false,
  },
  quota: {
    title: "Quota exhausted — check your API billing.",
    message: "Your {provider} account has no remaining credit for API requests.",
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
    message: "The AI service did not answer in time. Try again.",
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
    title: "Couldn't read the selection",
    message: "Select the text again and click Improve.",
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
