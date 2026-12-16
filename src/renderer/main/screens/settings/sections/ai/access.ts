import type { ProviderStatus } from "../../../../../../shared/ai/providers";

export function accessSummary(status: ProviderStatus): string {
  if (!status.configured) return "No key saved";
  if (status.connection === "connected") {
    if (status.verifiedModel && status.verifiedModel === status.selectedModel)
      return "Model access verified by a successful request this session";
    return status.id === "custom"
      ? "Endpoint responded. A public list cannot verify authentication or model access."
      : "Authentication check passed. Model access unverified.";
  }
  return (
    status.message ||
    {
      untested: "Key saved locally. Connection not yet tested.",
      testing: "Checking provider access…",
      offline: "Offline. Check your internet connection.",
      invalid: "Key rejected. Check for an invalid or revoked key.",
      failed: "Connection failed. Check your provider settings.",
      "not-configured": "Check your saved key.",
    }[status.connection]
  );
}
