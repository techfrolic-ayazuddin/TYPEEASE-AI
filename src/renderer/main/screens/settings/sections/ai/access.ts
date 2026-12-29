import type { ProviderStatus } from "../../../../../../shared/ai/providers";

export function accessSummary(status: ProviderStatus): string {
  if (!status.configured) return "No key saved";
  if (status.connection === "connected") {
    if (status.message) return status.message; // For example: the chosen model is not in the list.
    if (status.verifiedModel && status.verifiedModel === status.selectedModel)
      return "Ready. This model has already answered a request since you started TypeEase AI.";
    return status.id === "custom"
      ? "The server answered. Your key and model are checked with your first request."
      : "Your key was accepted. The model is checked with your first request.";
  }
  return (
    status.message ||
    {
      untested: "Key saved on this PC, not yet tested.",
      testing: "Checking your key…",
      offline: "Offline. Check your internet connection.",
      invalid: "Key rejected. It may be mistyped, expired or revoked.",
      failed: "Could not connect. Check the settings of this provider.",
      "not-configured": "Check your saved key.",
    }[status.connection]
  );
}
