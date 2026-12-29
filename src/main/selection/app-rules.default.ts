/**
 * TypeEase AI - Built-in per-application detection rules (Stage 3).
 *
 * Users can override any unlocked rule in Settings → Apps. Locked rules mirror the native helper's
 * SecurityFilter (terminals, password managers): the helper blocks them regardless of what is sent.
 * Only verified behaviour may be described as working; see docs/compatibility-matrix.md.
 */
import type { AppMode } from "../../shared/types/helper";

export interface DefaultAppRule {
  process: string;
  name: string;
  mode: AppMode;
  locked?: boolean;
  lockReason?: string;
  note?: string;
  /** Another program of an app that is already listed. Settings shows and changes them together. */
  sameAppAs?: string;
}

/** Applications without a rule: UI Automation only, never the clipboard. */
export const UNKNOWN_APP_MODE: AppMode = "uia-auto";

const TERMINAL = "Terminals are always excluded for safety";
const SECRETS = "Password managers are always excluded";
const UNTESTED = "Not tested yet";

export const DEFAULT_APP_RULES: readonly DefaultAppRule[] = [
  { process: "notepad.exe", name: "Notepad", mode: "uia-auto" },
  {
    process: "winword.exe",
    name: "Microsoft Word",
    mode: "clipboard-auto",
    note: "Tested with Word 2010. TypeEase may copy your selection for a moment, then restores your clipboard.",
  },
  { process: "chrome.exe", name: "Google Chrome", mode: "uia-auto" },
  { process: "msedge.exe", name: "Microsoft Edge", mode: "uia-auto", note: UNTESTED },
  { process: "outlook.exe", name: "Outlook (classic)", mode: "uia-auto", note: UNTESTED },
  { process: "olk.exe", name: "Outlook (new)", mode: "uia-auto", note: UNTESTED },
  { process: "whatsapp.exe", name: "WhatsApp", mode: "uia-auto", note: UNTESTED },
  { process: "whatsapp.root.exe", name: "WhatsApp", mode: "uia-auto", note: UNTESTED, sameAppAs: "whatsapp.exe" },
  { process: "ms-teams.exe", name: "Microsoft Teams", mode: "uia-auto", note: UNTESTED },
  { process: "teams.exe", name: "Microsoft Teams (classic)", mode: "uia-auto", note: UNTESTED },
  { process: "code.exe", name: "Visual Studio Code", mode: "disabled", note: "Code editor, off by default" },
  {
    process: "excel.exe",
    name: "Microsoft Excel",
    mode: "disabled",
    note: "Spreadsheet cells, off by default",
  },
  {
    process: "windowsterminal.exe",
    name: "Windows Terminal",
    mode: "disabled",
    locked: true,
    lockReason: TERMINAL,
  },
  { process: "cmd.exe", name: "Command Prompt", mode: "disabled", locked: true, lockReason: TERMINAL },
  {
    process: "conhost.exe",
    name: "Console Window Host",
    mode: "disabled",
    locked: true,
    lockReason: TERMINAL,
  },
  {
    process: "powershell.exe",
    name: "Windows PowerShell",
    mode: "disabled",
    locked: true,
    lockReason: TERMINAL,
  },
  { process: "pwsh.exe", name: "PowerShell", mode: "disabled", locked: true, lockReason: TERMINAL },
  { process: "1password.exe", name: "1Password", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "bitwarden.exe", name: "Bitwarden", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "keepass.exe", name: "KeePass", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "keepassxc.exe", name: "KeePassXC", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "lastpass.exe", name: "LastPass", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "dashlane.exe", name: "Dashlane", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "nordpass.exe", name: "NordPass", mode: "disabled", locked: true, lockReason: SECRETS },
  { process: "protonpass.exe", name: "Proton Pass", mode: "disabled", locked: true, lockReason: SECRETS },
];
