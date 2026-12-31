# Changelog

## 1.1.2 — Experimental prerelease

- Keep the selected output language when switching dictation modes. Review the original if translation fails.
- Check focus between typing steps and offer Copy when recording is allowed but the insertion point is uncertain.
- Improve insertion in Chromium editors, Word 2010, Notepad and WhatsApp Desktop.
- Show voice setup on the dashboard and hide History filters when history is off.
- Default new Groq writing setups to openai/gpt-oss-20b. Keep existing model choices.

See the [release notes](docs/RELEASE-NOTES-v1.1.2.md) for installer verification and open recording and memory issues.

## 1.1.1 — Experimental prerelease

**Experimental prerelease for Windows x64. The installer is unsigned.** Windows may warn or block it. Check the file before opening it, and stop if the hash differs or Windows blocks setup.

### Writing and setup

- The three-step guide covers provider setup, an offline example and your first edit. Existing users can go straight to Settings.
- Correct a single word, improve a draft or change its tone. Hindi and Hinglish improvements include translation, Roman Hindi and Devanagari conversion, and Hindi History search.
- Press the capture shortcut again to focus the popup. Use Tab, arrow keys, Enter, Space and Esc to navigate.
- Connection errors explain the next step. Cancel a slow request and keep the last good preview. Use your own API keys. Writing and transcription have separate provider settings, charges and limits. ChatGPT sign-in is disabled in this installer.

### Voice Typing

- Hold Push-to-Talk and release to finish, or press the Hands-free shortcut once to start and again to stop. Lock lets you release the held shortcut. The redesigned waveform overlay provides Stop and Cancel controls.
- Choose the standard two-minute limit or an experimental 5, 10 or **15-minute** session. Extended transcription can send multiple requests after Stop.
- Review the original transcript before using Smart Formatting. Recover available audio or partial results and selectively retry eligible missing segments. Recovery can expire after five minutes.
- Automatic insertion starts off. TypeEase checks the target and caret again before inserting. When insertion is unavailable, use Copy and paste manually if recording is supported.

### Fixes and performance

The overlay loads on demand when voice is off. Extended recording can reuse a suspended audio context. Fixes cover repeated audio timestamps, microphone permission after the writing popup, Notepad Apply and failed writing requests. Dependency updates address eight moderate npm findings in the updater and build tools. Production auto-updates remain disabled.

### Known limitations

- **Recording (J2)** — One short test stopped unexpectedly shortly after Listening began. The cause remains open after 600 successful generated-audio repeats. First-hold reliability varies. Check the transcript before relying on it.
- **Memory (J3)** — An accelerated recording run ended at about 434 MiB of private renderer memory. A separate two-recording run settled near 41 MiB after five idle minutes. Sustained memory use remains unverified. Keep important sessions short.
- **Compatibility** — Word, Teams and browser editors can reject capture or insertion. Password fields and restricted apps are blocked. Clean installation, upgrade, uninstall and reinstall remain pending in a disposable Windows environment.

### Install or upgrade

Download `TypeEase-AI-Setup-1.1.1.exe` (180,084,243 bytes) and `SHA256SUMS-v1.1.1.txt` from this release. Run the following in PowerShell in the download folder.

```powershell
Get-FileHash .\TypeEase-AI-Setup-1.1.1.exe -Algorithm SHA256
```

Compare every character with the checksum file and this value.

`169ccddd45576eb31363e0c51c03f98b8745977a635894bb7ce1aff4c1fe818c`

Back up important settings before upgrading. Exit TypeEase from the tray, install for the same Windows user and check your provider settings after restarting. The installer is designed to retain the profile. Keep the previous installer available.

For the best initial experience, please download and install TypeEase AI and try its writing improvement, grammar correction, translation and voice typing features in Windows Notepad. Automatic text insertion compatibility varies across applications.

## 1.1.0 — Published

[Windows release and original notes](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.0). Includes guided setup, separate voice shortcuts, transcript review and privacy controls. Stop before the two-minute limit.

## 1.0.0

[Original release](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.0.0). The historical competition evidence covers this version.
