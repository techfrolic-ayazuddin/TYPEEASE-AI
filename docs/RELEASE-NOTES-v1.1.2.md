# TypeEase AI v1.1.2 — Voice translation and editor support

**Experimental prerelease for Windows x64.** The installer is unsigned. Windows may display a warning or block setup. Installation, upgrade and uninstall have not been tested for this build. Exit TypeEase from the system tray before upgrading. Updates are manual.

## What changed

- Choose the language you speak and the language you want to write in. Switching between Fast and Smart Dictation keeps your language choice. Fast with **Keep original** skips the writing provider. If translation fails, review the original transcript.
- The dashboard shows voice shortcuts, language choices and missing setup steps. History hides its filters while history is off.
- In supported editors, TypeEase checks the target between short typing steps and stops if focus changes. It waits longer for text that is still arriving. New messages distinguish interrupted input from text the app could not verify. Check the field before pasting to avoid duplicates.
- Chromium editors handle placeholders, trailing text and blank lines more reliably. Word 2010 supports direct insertion of plain single-line text. TypeEase can locate the embedded editor in WhatsApp Desktop.
- New Groq writing setups default to `openai/gpt-oss-20b`. Saved model choices stay in place. If your provider retires a model, select an available one in Settings.

## Before dictating

Writing and transcription use your own provider API keys. ChatGPT sign-in is unavailable in this installer. Translation and formatting may incur separate charges. Check translations against the original. A translation can omit a sentence without TypeEase detecting it.

Automatic insertion is off by default. Try a blank Notepad document first. The owner confirmed insertion in Notepad, Teams, Word 2010, WhatsApp Desktop and the ChatGPT desktop app. Support depends on the field and app version. Slack, Gmail, ChatGPT Classic and newer Word versions remain unverified. Firefox passed 14 of 21 editor cases. Excel and VS Code are off by default.

If recording is allowed but the insertion point cannot be verified, use **Copy**. Multiple lines or more than 500 characters may need manual pasting. Password fields, terminals, password managers, elevated apps and disabled apps remain blocked.

## Open issues carried over from v1.1.1

- **Recording (J2)** — A short recording once stopped just after Listening began. The cause remains unknown. This case was not retested for v1.1.2.
- **Memory (J3)** — A previous accelerated recording run reached about 434 MiB of private renderer memory. Sustained use was not retested for v1.1.2.

## Verify the download

Download `TypeEase-AI-Setup-1.1.2.exe` (180,098,140 bytes) and `SHA256SUMS-v1.1.2.txt` from this release. In the download folder, run this PowerShell command.

```powershell
Get-FileHash .\TypeEase-AI-Setup-1.1.2.exe -Algorithm SHA256
```

Expected SHA-256 is `64a6f8468a4b7fb1f5e21a43825f94ea17908ddacee7fb1e063b754c7199bfd8`. Stop if the hash differs or Windows blocks setup.
