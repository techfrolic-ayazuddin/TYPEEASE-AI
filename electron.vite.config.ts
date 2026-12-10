import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Development-only CSP relaxation.
 *
 * The production CSP in src/renderer/main/index.html is strict (`script-src 'self'`).
 * In `npm run dev`, @vitejs/plugin-react injects an inline React Refresh preamble and
 * Vite's HMR client connects over WebSocket. Both are blocked by the strict policy, which
 * stops React from mounting. This plugin only runs on the dev server (`apply: "serve"`),
 * so built output keeps the strict policy unchanged.
 */
function devContentSecurityPolicy(): Plugin {
  return {
    name: "typeease:dev-csp",
    apply: "serve",
    transformIndexHtml(html: string) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://localhost:* http://localhost:*");
    },
  };
}

export default defineConfig({
  main: {
    plugins: [
      {
        name: "typeease:database-migrations",
        generateBundle() {
          const dir = resolve(__dirname, "src/main/storage/migrations");
          for (const name of readdirSync(dir).filter((name) => name.endsWith(".sql"))) {
            this.emitFile({
              type: "asset",
              fileName: "migrations/" + name,
              source: readFileSync(resolve(dir, name)),
            });
          }
        },
      },
    ],
    resolve: {
      alias: { "@shared": resolve(__dirname, "src/shared") },
    },
    build: {
      rollupOptions: {
        // sql.js initializes its Emscripten module through CommonJS at runtime.
        external: ["sql.js", "electron-updater", "builder-util-runtime"],
        input: {
          index: resolve(__dirname, "src/main/index.ts"),
        },
      },
    },
  },
  preload: {
    resolve: {
      alias: { "@shared": resolve(__dirname, "src/shared") },
    },
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, "src/preload/main.ts"),
          selectionButton: resolve(__dirname, "src/preload/selection-button.ts"),
          popup: resolve(__dirname, "src/preload/popup.ts"),
          voice: resolve(__dirname, "src/preload/voice.ts"),
        },
      },
    },
  },
  renderer: {
    // Vite root is src/renderer, so the main window document is served at /main/index.html.
    root: resolve(__dirname, "src/renderer"),
    resolve: {
      alias: {
        "@shared": resolve(__dirname, "src/shared"),
        "@renderer": resolve(__dirname, "src/renderer"),
      },
    },
    plugins: [react(), tailwindcss(), devContentSecurityPolicy()],
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, "src/renderer/main/index.html"),
          selectionButton: resolve(__dirname, "src/renderer/selection-button/index.html"),
          popup: resolve(__dirname, "src/renderer/popup/index.html"),
          voice: resolve(__dirname, "src/renderer/voice/index.html"),
        },
      },
    },
  },
});
