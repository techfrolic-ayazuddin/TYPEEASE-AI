import type { StartupStatus } from "../../shared/distribution";
export const STARTUP_ARG = "--startup";
export const isStartupLaunch = (args: readonly string[]): boolean => args.includes(STARTUP_ARG);
interface LoginItems {
  getLoginItemSettings(options: { path: string; args: string[] }): {
    openAtLogin: boolean;
    executableWillLaunchAtLogin?: boolean;
  };
  setLoginItemSettings(options: { openAtLogin: boolean; path: string; args: string[]; name: string }): void;
}
/** Read on launch; write only after an explicit preference change. Respect Windows' Startup Apps switch. */
export class StartupRegistration {
  constructor(
    private readonly api: LoginItems,
    private readonly packaged: boolean,
    private readonly executable: string,
  ) {}
  read(): StartupStatus {
    if (!this.packaged)
      return { supported: false, enabled: false, message: "Available in the installed Windows app." };
    try {
      const actual = this.api.getLoginItemSettings({ path: this.executable, args: [STARTUP_ARG] });
      const enabled = actual.openAtLogin && actual.executableWillLaunchAtLogin !== false;
      return {
        supported: true,
        enabled,
        message: enabled
          ? "TypeEase AI starts with Windows, next to the clock."
          : "Off. You can also check Windows Settings → Apps → Startup.",
      };
    } catch {
      return { supported: true, enabled: false, message: "Windows did not report your startup setting." };
    }
  }
  apply(enabled: boolean): StartupStatus {
    if (!this.packaged) return this.read();
    try {
      this.api.setLoginItemSettings({
        openAtLogin: enabled,
        path: this.executable,
        args: [STARTUP_ARG],
        name: "TypeEase AI",
      });
      const status = this.read();
      if (status.enabled !== enabled)
        return {
          ...status,
          message: "Windows did not apply this startup choice. Check Windows Settings → Startup apps.",
        };
      return status;
    } catch {
      return {
        supported: true,
        enabled: false,
        message: "Your startup setting could not be changed. Try again.",
      };
    }
  }
}
