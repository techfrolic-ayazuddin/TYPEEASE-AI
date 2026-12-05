# Stage 1: Desktop foundation

**Status:** Complete, verified on Windows 11 (Electron 31.7.7, Node 22.23.2) on 2026-12-04.

## Scope

A secure Electron desktop shell with a premium dark UI, reusable components, persistent basic
settings, a system tray and window lifecycle. No writing-assistant functionality.

## Delivered

### Screens

- **Dashboard:** time-based greeting, product description, live status panel (desktop app, tray,
  writing assistant "Coming soon"), four overview metrics at honest zero, Recent activity empty state,
  Quick actions (settings, shortcuts, history, hide to tray), "How TypeEase AI will work" steps.
- **History:** search field (Ctrl+K), filter chips, date filter placeholder, entry count, empty and
  no-match states, link to privacy settings, "How writing history will work" explainer. No storage.
- **Settings:** two-pane layout with nine sections:
  - General: launch at startup, keep running when closed, minimize to tray, tray info
  - Language: display language, writing-language previews (English, हिन्दी, Hinglish)
  - AI: planned (disabled controls, no credentials)
  - Shortcuts: working in-app shortcuts, global shortcuts placeholder
  - Apps: planned
  - Appearance: theme (dark), interface scale 90/100/110%, reduce motion
  - Privacy: keep-history preference, a complete list of what is stored
  - Advanced: open logs folder, DevTools (dev), reset settings (confirm), quit
  - About: brand, version and runtime information from the main process
- **Design Preview** (development only): tokens, typography, every component variant/state, toasts.

### Components (`src/shared/ui`)

Button (primary, secondary, ghost, danger, icon; sm/md/lg/icon sizes; loading/disabled), IconButton,
Card (+ header/title/description/content/footer), Badge, Chip, Toggle, Skeleton (+ text/card), Toast
(provider + `useToast`), Input, Kbd/KeyCombo, SegmentedControl, EmptyState, BrandMark.

### Desktop behaviour

Frameless window with native caption buttons (`titleBarOverlay`), 1100×720 default, 900×600 minimum,
persisted bounds; close-to-tray; tray left-click/Open restore, Pause disabled placeholder, Exit quits;
single-instance focus; window-local shortcuts; interface scale and reduce motion.

### Platform

Typed IPC with trusted-sender checks and Zod validation, strict CSP, sandboxed renderer, electron-log
logging, electron-store settings with versioned migration, generated app/tray icons, electron-builder
config, 32 unit tests.

## Black-screen fix (recorded for future stages)

Symptom: `npm run dev` showed a black window whose DOM was `<html><head></head><body></body></html>`.

1. **Root cause:** the renderer Vite root is `src/renderer`, so the page is served at
   `http://localhost:<port>/main/index.html`. The main process loaded the bare
   `ELECTRON_RENDERER_URL` (`/`), which returned **HTTP 404 with an empty body**.
   Fix: `main-window.ts` now loads `new URL("main/index.html", ELECTRON_RENDERER_URL)`.
2. **Next blocker:** the strict CSP (`script-src 'self'`) blocked @vitejs/plugin-react's inline React
   Refresh preamble, and `connect-src` blocked the HMR websocket (port was hard-coded to 5173).
   Fix: a dev-server-only Vite plugin relaxes those two directives. Production CSP is unchanged.
3. **Styling gap:** Tailwind v4 scanned only `src/renderer`, so classes used only in `src/shared/ui`
   were missing. Fix: `@source "../../shared"` in `index.css`.

A dev diagnostic now logs `Renderer mounted` or `Renderer root is empty after load`, plus load
failures, console errors, preload errors and renderer crashes.

## Verification

| Check                                                   | Result                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| `npm run typecheck` (node + web)                        | Pass                                                         |
| `npm run lint` (zero warnings)                          | Pass                                                         |
| `npm test`                                              | Pass (5 files, 32 tests)                                     |
| `npm run build`                                         | Pass                                                         |
| `npm run dev` renders UI                                | Pass. "Renderer mounted", no console errors                  |
| Dashboard / History / Settings (all 9) / Design Preview | Rendered and screenshotted via CDP                           |
| Fonts (Inter, Noto Sans Devanagari)                     | Loaded (`document.fonts.check`)                              |
| Renderer isolation                                      | `require`/`process` undefined; invalid IPC payloads rejected |
| Resize                                                  | 500×400 request clamped to 900×600; larger sizes applied     |
| Close (WM_CLOSE / ✕)                                    | Window hidden, process alive, "hidden to tray" logged        |
| Tray icon                                               | Present in notification area; left-click restored window     |
| Second launch                                           | Exited immediately; existing window shown                    |
| Quit (`quitApp`, same path as tray Exit)                | Process tree fully exited                                    |

Not automated: clicking the **Open** and **Exit** items inside the tray's right-click menu. Both call
the same functions verified above (`showMainWindow`, `quitApp`); confirm by hand once.

## Other fixes during Stage 1 completion

- The tray icon was an SVG data URL, which Windows `nativeImage` cannot decode, so the icon was
  invisible. It's now generated PNG/ICO assets (`npm run icons`).
- Removed the duplicate window controls (custom buttons drawn on top of the native overlay).
- `html { font-size: 14px }` shrank every rem-based Tailwind size to 87.5%. The root is now 16px
  (a true 4px grid) and body text is 14px.
- Removed a dev-only certificate-error bypass, a global `Ctrl+Shift+I` hotkey and the plain-text
  `ai.apiKey` setting. Production checks now use `app.isPackaged` instead of `NODE_ENV`.
- ESLint previously ran with no effective rules. It now uses typescript-eslint, react-hooks and Prettier.
- zod upgraded from 3 to 4.6.7 (GHSA-mrhx-c7xc-m3w5). Production dependencies: 0 known vulnerabilities.

## Known issues and follow-ups

- **Toolchain upgrade (recommended before any public release).** `npm audit` still reports advisories
  in packages that need major upgrades: Electron 31 → 45 (also the shipped runtime), electron-builder
  24 → 26, electron-vite 2 → 6, Vite 5 → 8, Vitest 2 → 5. Do this as a dedicated task. Watch for the
  Electron `console-message` event signature change and electron-vite config changes.
- The tray right-click menu items (Open, Exit) were verified through the functions they call, not by
  an automated click on the menu itself.
- Light/system themes, interface languages other than English, Pause, per-app rules and global
  shortcuts are intentionally placeholders.
