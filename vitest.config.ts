import { defineConfig } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
      "@renderer": resolve(__dirname, "src/renderer"),
    },
  },
  test: {
    environment: "node",
    // Offline by default: any non-loopback connection fails the test that made it.
    setupFiles: ["tests/setup/network-guard.ts"],
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
