import { execFile } from "node:child_process";
import { join } from "node:path";

/** Fixed PowerShell source; paths are environment data, never interpolated into shell code. Fail closed. */
export function verifyWindowsSignature(path: string, publisher: string, version?: string): Promise<boolean> {
  const source =
    "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:TYPEEASE_VERIFY_FILE; if($s.Status -ne 'Valid'){exit 1}; $n=$s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false); if($n -cne $env:TYPEEASE_VERIFY_PUBLISHER){exit 2}; if($env:TYPEEASE_VERIFY_VERSION){$v=(Get-Item -LiteralPath $env:TYPEEASE_VERIFY_FILE).VersionInfo.ProductVersion; if(($v -cne $env:TYPEEASE_VERIFY_VERSION) -and ($v -cne ($env:TYPEEASE_VERIFY_VERSION+'.0'))){exit 3}}; exit 0";
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve(false);
    execFile(
      join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", source],
      {
        windowsHide: true,
        timeout: 30_000,
        env: {
          ...process.env,
          TYPEEASE_VERIFY_FILE: path,
          TYPEEASE_VERIFY_PUBLISHER: publisher,
          TYPEEASE_VERIFY_VERSION: version ?? "",
        },
      },
      (error) => resolve(!error),
    );
  });
}
