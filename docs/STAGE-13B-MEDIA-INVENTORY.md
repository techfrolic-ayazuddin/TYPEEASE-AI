# Stage 13B media inventory

This original 37-row plan is retained for traceability. Stage 13B delivered 25 real-window GIFs covering settings and labeled mock popup states; none is claimed as a complete capture-to-Apply or microphone workflow. See the [current coverage and exact remaining steps](MEDIA-RECORDING-PLAN.md) and [measured media manifest](media-manifest.json). Use a disposable Windows profile, synthetic text and keys reserved for the recording. Expected text below is illustrative; provider wording varies. Record an actual application run and label the editor, provider, model and verification scope. Do not show a live secret or a private document.

**Scope key:** S = a currently supported/verified path can be shown; C = Copy-only; U = physical editor or hardware acceptance remains unverified. **Authorization key:** W = a live writing provider and key; M = microphone permission and live OpenAI/Groq transcription; N = neither. Use mocks only when the recording is clearly labeled synthetic.

| Suggested GIF | Feature heading | Screen or workflow | Synthetic input → illustrative output | Interaction to show | Scope | Authorization |
| --- | --- | --- | --- | --- | --- | --- |
| `01-provider-setup.gif` | Writing provider and model | Settings → AI | Test key → connection status | Select provider, model, test; keep key masked | Live connectivity varies | W |
| `02-improve.gif` | Improve | Selection → popup | “i has sent teh file” → “I sent the file.” | Review, Apply to a verified target or Copy | Editor Apply U | W |
| `03-grammar.gif` | Fix Grammar | Selection → popup | “She go yesterday.” → “She went yesterday.” | Review correction | Editor Apply U | W |
| `04-professional.gif` | Professional | Selection → popup | “Send it soon.” → “Please send it when you can.” | Choose professional mode | Editor Apply U | W |
| `05-friendly.gif` | Friendly | Selection → popup | “Your request was received.” → “Thanks, I got your request.” | Choose friendly mode | Editor Apply U | W |
| `06-simplify.gif` | Simplify | More actions → popup | “Commence the process.” → “Start the process.” | Open More actions | Editor Apply U | W |
| `07-shorten.gif` | Shorten | More actions → popup | “I am writing to let you know…” → shorter draft | Compare versions | Editor Apply U | W |
| `08-rewrite.gif` | Rewrite | More actions → popup | “We will talk tomorrow.” → alternate phrasing | Review result | Editor Apply U | W |
| `09-expand.gif` | Expand | More actions → popup | “Meeting at 3.” → fuller notice | Review result | Editor Apply U | W |
| `10-change-tone.gif` | Change Tone | Tone picker → popup | “Fix this.” → polite draft | Pick a tone and review | Editor Apply U | W |
| `11-variations.gif` | More Variations | Popup variation chips | “The draft is ready.” → alternatives | Choose chip, request More, compare | Editor Apply U | W |
| `12-custom-instructions.gif` | Custom AI Instructions | Settings → selection action | “Update sent.” → user-specified form | Save synthetic instruction, invoke, review | Editor Apply U | W |
| `13-writing-style.gif` | Personal Writing Style | Settings → popup | “Project complete.” → preferred style | Set style, run action | Editor Apply U | W |
| `14-dictionary.gif` | Personal Dictionary | Settings → popup | “TypeEaseAI is ready.” → name preserved | Add a synthetic term; inspect result | Validation is a guard, not guarantee | W |
| `15-smart-reply.gif` | Smart Reply | Message selection → popup | “Can we meet Friday?” → reply draft | Copy; no automatic send | C | W |
| `16-summarize.gif` | Summarize | Read-only selection → popup | Synthetic paragraph → short summary | Copy result; source unchanged | C; capture varies by editor | W |
| `17-explain.gif` | Explain | Read-only selection → popup | “Latency p95 is 34 ms.” → plain explanation | Copy result | C; capture varies by editor | W |
| `18-translation.gif` | Translation | Output language picker → popup | “Good morning.” → target-language text | Choose explicit language; review script | Editor Apply U; quality needs live review | W |
| `19-transliteration.gif` | Hindi transliteration | Explicit direction → popup | “namaste” → “नमस्ते” | Show both directions separately | Editor Apply U; Hindi pair only | W |
| `20-manual-voice.gif` | Manual Voice Typing | Main voice drawer | Spoken “Meeting starts at noon.” → transcript | Start, stop, review and Copy | M; live quality unverified | M |
| `21-ptt.gif` | Push-to-Talk | Target app + overlay | Spoken synthetic sentence → transcript | Hold/release approved shortcut | M; target insertion U | M |
| `22-voice-shortcuts.gif` | Voice shortcut settings | Settings → Shortcuts | Ctrl+Space → alternate approved pair | Show approved list and main-window pause | Four supported pairs only | N |
| `23-voice-languages.gif` | Spoken and output language | Voice settings → overlay | Spoken Hindi → chosen script | Set spoken hint and output preference separately | Live language quality U | M + W if converting |
| `24-voice-improve.gif` | Optional voice improvement | Voice settings → overlay | Rough transcript → edited text | Compare original and converted output | Live quality U | M + W |
| `25-voice-insert.gif` | Guarded voice insertion | Win32 Edit / modern Notepad | Spoken “Sample note.” → target text | Enable auto-insert; demonstrate fresh target | Narrow adapters; physical proof needed | M |
| `26-voice-copy.gif` | Voice Copy fallback | Unsupported editor → overlay | Transcript → clipboard | Show Copy when insertion unavailable | C | M |
| `27-per-app-mode.gif` | Per-app writing mode | Settings → Apps → popup | Synthetic sentence → app default mode | Assign mode to a test app | Capture/Apply app-dependent | W |
| `28-selected-apps.gif` | Selected-app restriction | Settings → Apps | Allowed test app → action | Allow app; show denied app without cloud call | Identity-dependent; verify on device | N or W for allowed action |
| `29-capture-policy.gif` | Capture rules | Settings → Apps | Synthetic selection → popup | Show auto/clipboard/shortcut/off choices | Editor behavior varies | W |
| `30-history.gif` | History | Main → History | Synthetic action → local entry | Search, filter, Copy and delete | History text depends on privacy setting | N after synthetic action |
| `31-dashboard.gif` | Dashboard | Main → Dashboard | Synthetic usage → count | Show local usage summary | Metadata only if history disabled | N after synthetic action |
| `32-privacy.gif` | Privacy and retention | Settings → Privacy | Synthetic entry → retention choice | Toggle history; clear data | Existing rows need explicit clear | N |
| `33-themes.gif` | Themes | Settings → Appearance | Light → Dark | Switch theme and Follow Windows | Verify on recorded display | N |
| `34-tray.gif` | System tray | Tray menu | Window hidden → reopened | Close to tray; reopen; Exit | Windows tray UI | N |
| `35-autostart.gif` | Auto-start | Settings → General | Off → On | Show setting, then controlled restart | Packaged app only; avoid changing owner startup | N |
| `36-installer.gif` | Windows installer | Disposable VM | Installer → first launch | Per-user steps and shortcut choice | Clean-VM acceptance pending | N |
| `37-update-policy.gif` | Update status | Settings → About | Disabled policy → status | Explain disabled production updates | No live update available | N |

The selection button, writing popup, change view, manual voice drawer and floating overlay should be visible in relevant clips. Use a marked synthetic or read-only test target for Copy-only actions. Stage 13B should first complete the outstanding physical editor and microphone checks before presenting those clips as compatibility evidence.
