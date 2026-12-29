"""Rebuild the Stage 13A Mermaid sources and dependency-free SVG exports.

Run from the repository root: python docs/diagrams/generate.py
The SVGs are deliberately simple so they remain readable in Markdown and PDF.
"""

from pathlib import Path
from html import escape
import textwrap

OUT = Path(__file__).resolve().parent

# Each row reads left to right; rows read top to bottom. A card can contain a
# second line after a pipe. The source and export use the same labels.
FLOWS = {
    "system-architecture": ("System architecture", [
        ["Windows editor|selection / caret", "C# native helper|UIA, hooks, guarded input", "Electron main|policy and orchestration", "Preload IPC|typed, trusted bridge"],
        ["React windows|main, popup, selection, voice", "Writing AI service|active provider only", "Cloud writing provider|explicit request", "Cloud speech provider|OpenAI or Groq"],
        ["Local persistence|settings, encrypted secrets, SQLite", "System tray|lifecycle and shortcuts", "NSIS package / updater|updates disabled in candidate"]]),
    "component-architecture": ("Component architecture", [
        ["native/TypeEase.Agent|Windows UIA and input", "src/main/selection|capture policy and session", "src/main/index.ts + ipc.ts|lifecycle and trusted routes", "src/preload|per-window APIs"],
        ["src/renderer|main, popup, button, voice", "src/main/ai|registry, adapters, requests", "src/main/language|detect and ScriptGuard", "src/main/voice|session and insertion"],
        ["src/shared|contracts and catalogs", "src/main/storage|SQL.js and repositories", "build/ + electron-builder.yml|Windows distribution"]]),
    "context-data-flow": ("Context data flow | local and cloud", [
        ["Windows application|selected text / target", "LOCAL: helper + Electron|validate, route, review", "CLOUD: active writing provider|text request / result"],
        ["User microphone|explicit recording", "LOCAL: bounded audio session|memory, cleanup", "CLOUD: OpenAI or Groq|transcription"],
        ["LOCAL: popup / voice review|Apply, insert or Copy", "LOCAL: storage|optional history + usage", "Windows application|verified target only"]]),
    "level1-data-flow": ("Level 1 data flow", [
        ["1. Capture selection|helper / Windows UIA", "2. Validate policy|app, password, target", "3. Prepare request|mode, language, preferences", "4. Stream response|active writing provider"],
        ["5. Validate output|ScriptGuard, request state", "6. Review result|popup / Copy", "7. Reverify + Apply|helper guarded replacement", "8. Store event|history opt-in + usage"],
        ["Voice branch: capture audio|memory bounded", "Transcribe|OpenAI or Groq cloud", "Optional conversion|writing provider", "Insert or Copy|fresh target check"]]),
    "user-journey": ("User journey", [
        ["Install per user|NSIS x64", "Open setup guide|connect, try, edit", "Set writing provider|key and model", "Set preferences|apps, languages, voice"],
        ["Select text or start voice|explicit action", "Review result|popup or voice overlay", "Apply where supported|fresh target check", "Copy fallback|read-only / unsupported"],
        ["History and dashboard|local data", "Settings / tray|manage or exit"]]),
    "writing-workflow": ("Selected-text writing workflow", [
        ["Select text|supported editable target", "Invoke action|button or shortcut", "Check target / policy|sensitive app exclusion", "Send to active AI provider|explicit cloud request"],
        ["Stream and validate|cancel / retry if needed", "Review popup|mode and alternatives", "Apply|reverify focus and selection", "If stale / read-only|Copy or retry"]]),
    "ai-provider-architecture": ("AI provider architecture", [
        ["Settings|provider, model, key", "Encrypted secrets|Windows safeStorage", "AI service|timeouts, retry, cache", "Provider registry|adapter isolation"],
        ["OpenAI Responses|writing", "Gemini / Anthropic|native writing APIs", "9 compatible routes|OpenRouter, Qwen, Z.ai, DeepSeek, Groq, Grok, Cerebras, Mistral, Custom", "Active provider only|no silent switch"],
        ["Voice settings|separate choice", "Transcription|OpenAI or Groq", "Transcript|optional writing conversion"]]),
    "voice-architecture": ("Voice session and process boundaries", [
        ["Explicit start|Hold, toggle or manual", "Main process|Check policy and session", "Renderer|WebM or extended PCM"],
        ["Stop|Validate finalized audio", "Speech service|OpenAI or Groq", "Delivery|Format or preserve, then guard insertion"]]),
    "voice-segments": ("Extended capture and segment boundaries", [
        ["AudioWorklet|Read mono input frames", "Input clock|Check frame continuity", "PCM conversion|Resample to 16 kHz"],
        ["Minute boundary|Seal independent WAV", "Stop|Drain the final tail", "Verify|Check counts before upload"]]),
    "voice-scheduler": ("Transcription after recording", [
        ["Freeze audio|Keep segment indices", "Route|Apply provider limits", "Bound workers|Check time and cancellation"],
        ["Send once|Record success or failure", "Join by index|Ignore completion order", "Result|Complete or partial review"]]),
    "voice-recovery": ("Recovery after a segment fails", [
        ["Hold results|Preserve successful parts", "Review gaps|Identify missing pieces", "User choice|Copy, discard or retry"],
        ["If retry chosen|Confirm further requests", "Retry eligible gaps|Reassemble by index", "Return to review|Copy before expiry"]]),
    "voice-delivery": ("Automatic insertion gates", [
        ["Complete result|Exclude capped or partial", "Authorization|Opt-in and allowed app", "Capacity|Check output length"],
        ["Identity|Recheck app and focus", "Caret|Verify writable target", "Single write|Review on failed checks"]]),
    "voice-formatting": ("Optional Smart Formatting", [
        ["Ordered original|Keep text for review", "Choice|Preserve or transform", "If transforming|Check writing budget"],
        ["Prepare|Style and language rules", "Writing route|Request one conversion", "Validate|Keep original on warning"]]),
    "voice-cleanup": ("Cancellation and fault handling", [
        ["Cancel or fault|Invalidate session work", "End capture|Stop tracks and drain timer", "Disconnect|Release port and context"],
        ["Stop pending work|Abort active requests", "Release memory|Discard job and buffers", "Terminal state|No automatic restart"]]),
    "language-pipeline": ("Language processing pipeline", [
        ["Selected text|language detection", "Writing mode / direction|translate or transliterate", "Prompt + preferences|dictionary / style", "ScriptGuard|validate result"],
        ["Speech hint|Auto + 9 choices", "Transcription provider|recognition only", "Original transcript|separate intermediate", "Output preference|Preserve + 11 choices"],
        ["Optional writing conversion|language / style", "Validate output|corrective retry when safe", "Review / Copy / Insert|target policy applies"]]),
    "security-boundaries": ("Security and trust boundaries", [
        ["Untrusted editor content|local capture", "Native helper boundary|password / app / target checks", "Electron main boundary|trusted IPC and validation", "Sandboxed renderer|context isolated"],
        ["Windows user profile|settings + SQLite", "Windows safeStorage|encrypted credentials", "Cloud boundary|explicit writing or speech", "No automatic send|user reviews result"],
        ["Downloaded update boundary|metadata, hash, signature", "Production update disabled|unsigned candidate"]]),
    "windows-deployment": ("Windows deployment architecture", [
        ["TypeScript / React build|Electron assets", "C# publish|self-contained .NET 10 helper", "SQL.js WASM + licenses|packaged resources", "electron-builder|Windows x64 NSIS"],
        ["Per-user install|no elevation", "Application start|main window + tray", "%APPDATA%/typeease-ai|settings, secrets, DB", "Uninstall|user data retained"],
        ["Update policy|disabled", "Future signed feed|hash + publisher verification"]]),
    "workflow-installation": ("Installation and first use", [["Run unsigned installer|Windows warning may appear", "Per-user install|choose shortcut", "Launch main window|three-step guide", "Use offline demo or connect|API key and model"], ["If install is blocked|stop / review artifact", "If provider unavailable|save settings, retry", "Start selected-text action|only after setup"]]),
    "workflow-provider-setup": ("Writing provider setup", [["Open Settings|writing provider", "Enter key / endpoint|where required", "Select or enter model|provider dependent", "Test connection|explicit request"], ["If validation fails|show error, keep settings", "Save credential|Windows encrypted storage", "Run writing action|active provider only"]]),
    "workflow-improvement": ("Improve selected text", [["Select editable text|target app", "Invoke Improve|policy check", "Stream and review|popup", "Apply|fresh selection verification"], ["If no selection|show guidance", "If target is stale|disable Apply", "If unsupported|Copy result"]]),
    "workflow-language": ("Translation and transliteration", [["Select text|capture and detect", "Choose language action|explicit direction", "Provider transform|script instructions", "Validate script|ScriptGuard"], ["If wrong script|one corrective retry", "If still invalid|show error / Copy", "Apply only to valid target|otherwise Copy"]]),
    "workflow-instructions": ("Custom instructions", [["Write instructions|Settings", "Save preference|local storage", "Select text|invoke custom action", "Review provider result|popup"], ["If empty / invalid|edit instructions", "If target changed|Copy or retry", "Apply|only after revalidation"]]),
    "workflow-smart-reply": ("Smart Reply", [["Select message context|source text", "Choose Smart Reply|explicit action", "Generate response|active provider", "Review and Copy|no source replacement"], ["If no context|show error", "If provider fails|retry / cancel", "Paste manually|user controls send"]]),
    "workflow-content": ("Summarize or Explain", [["Select source content|read-only allowed", "Choose action|Summarize / Explain", "Review output|popup", "Copy|manual use"], ["If no content|show guidance", "If provider fails|retry / cancel", "Source unchanged|no Apply route"]]),
    "workflow-style": ("Personal writing style", [["Set style preferences|Settings", "Save locally|style profile", "Select text|choose writing mode", "Review styled result|popup"], ["If style unavailable|edit profile", "If target stale|Copy", "Apply only if verified|guarded replacement"]]),
    "workflow-manual-voice": ("Manual voice typing", [["Open voice drawer|explicit start", "Grant microphone|browser permission", "Record / stop|bounded session", "Transcribe in cloud|OpenAI or Groq"], ["If denied / oversized|error and cleanup", "Optional improve|writing provider", "Review and Copy / insert|target support applies"]]),
    "workflow-ptt": ("Push-to-Talk", [["Hold approved shortcut|target checked", "Record while held|overlay indicator", "Release|short tap cancels", "Transcribe|configured speech route"], ["Optional conversion|language / style", "If target stale|Copy review", "If supported + opted in|guarded insert", "Cleanup|tracks and buffers"]]),
    "workflow-voice-language": ("Voice output language", [["Choose spoken hint|recognition setting", "Choose output preference|Preserve or language", "Record / transcribe|original transcript", "Convert if needed|writing provider"], ["If conversion fails|review original / error", "Validate script|corrective retry", "Insert or Copy|target policy"]]),
    "workflow-selected-apps": ("Selected-app restriction", [["Enable restriction|Settings", "Choose allowed apps|local identity list", "Invoke writing / voice|current app identity", "If allowed|continue action"], ["If excluded or sensitive|stop before cloud request", "If app changes|cancel / disable Apply", "Copy only if output exists|user action"]]),
}

# These diagrams are component/relationship maps. Their card placement does not
# imply a sequential data transfer between adjacent cards.
MAPS = {"system-architecture", "component-architecture", "context-data-flow",
        "ai-provider-architecture", "voice-architecture", "security-boundaries",
        "windows-deployment"}

SEQUENCES = {
    "selected-text-sequence": ("Selected-text improvement and Apply", ["User", "Windows app", "Native helper", "Electron main", "AI provider", "Popup"], [
        (0, 1, "Select text / invoke"), (1, 2, "UIA selection + target"), (2, 3, "JSON-RPC capture"),
        (3, 3, "Validate app, text, policy"), (3, 4, "Request active model"), (4, 3, "Stream response"),
        (3, 5, "Validated result"), (5, 0, "Review; choose Apply / Copy"), (0, 5, "Apply"),
        (5, 3, "Apply request"), (3, 2, "Reverify focus / selection"), (2, 1, "Guarded replacement or refuse"),
        (3, 5, "On refusal: Copy / retry")]),
    "ptt-sequence": ("Push-to-Talk voice typing", ["User", "Native helper", "Electron main", "Voice overlay", "Speech provider", "Writing provider"], [
        (0, 1, "Hold approved shortcut"), (1, 2, "Target / policy event"), (2, 3, "Start bounded recording"),
        (0, 1, "Release shortcut"), (1, 2, "Release / target state"), (2, 3, "Stop; collect audio"),
        (3, 2, "Audio bytes in memory"), (2, 4, "Transcribe via OpenAI / Groq"), (4, 2, "Original transcript"),
        (2, 5, "Optional language / style conversion"), (5, 2, "Converted text"),
        (2, 2, "Validate output and target"), (2, 1, "Insert only if authorized"),
        (1, 3, "Inserted or Copy review"), (3, 0, "Review / Copy; cleanup")]),
    "provider-setup-sequence": ("Writing provider configuration", ["User", "Settings UI", "Preload", "Electron main", "Encrypted store", "Provider"], [
        (0, 1, "Choose provider / model; enter key"), (1, 2, "Typed settings call"), (2, 3, "Trusted IPC"),
        (3, 3, "Validate provider / model"), (3, 4, "Encrypt and save key"), (0, 1, "Test connection"),
        (1, 2, "Test request"), (2, 3, "Trusted IPC"), (3, 5, "Scoped validation request"),
        (5, 3, "Success / error"), (3, 1, "Display result")]),
    "shutdown-sequence": ("Application shutdown", ["User", "Tray / window", "Electron main", "Voice / AI work", "Storage", "Native helper"], [
        (0, 1, "Exit"), (1, 2, "Quit request"), (2, 3, "Cancel active sessions"),
        (3, 2, "Release audio / requests"), (2, 4, "Flush pending writes"), (4, 2, "Persistence complete"),
        (2, 5, "Graceful helper shutdown"), (5, 2, "Exit / process cleanup"), (2, 0, "Application exits")]),
    "update-sequence": ("Secure update | production path disabled", ["User", "Electron main", "Update feed", "Downloader", "Verifier", "Installer"], [
        (0, 1, "Manual check; disabled in candidate"), (1, 2, "Fetch trusted metadata if enabled"),
        (2, 1, "Exact version, name, size, SHA-512"), (1, 4, "Validate metadata"),
        (1, 3, "Download to controlled path"), (3, 4, "Verify bytes + Authenticode publisher"),
        (4, 1, "Accept / reject"), (1, 0, "Ask before restart"), (0, 1, "Approve"),
        (1, 5, "Install on restart")]),
}

def wrap(s, width=25):
    return textwrap.wrap(s, width=width, break_long_words=False, break_on_hyphens=False) or [""]

def card_svg(x, y, w, h, value, number):
    title, _, detail = value.partition("|")
    title_lines=wrap(title, 21)
    lines = title_lines + (wrap(detail, 29) if detail else [])
    font = 15 if len(lines) < 4 else 13
    out = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="#ffffff" stroke="#9ab3c8" stroke-width="1.5"/>',
           f'<circle cx="{x+19}" cy="{y+19}" r="11" fill="#14648b"/><text x="{x+19}" y="{y+23}" text-anchor="middle" fill="white" font-size="10" font-weight="700">{number}</text>']
    yy = y + 28
    for i, line in enumerate(lines[:5]):
        color = "#172e45" if i < len(title_lines) else "#52667a"
        weight = "700" if i == 0 else "400"
        tx=x+38 if i==0 else x+14
        out.append(f'<text x="{tx}" y="{yy}" fill="{color}" font-size="{font}" font-weight="{weight}">{escape(line)}</text>')
        yy += 18
    return "".join(out)

def flow_svg(title, rows, arrows=True, branch=False):
    cols = max(map(len, rows)); w = 236; h = 126; gap = 34; margin = 28
    width = margin * 2 + cols * w + (cols-1) * gap
    height = 92 + len(rows) * h + (len(rows)-1) * 43 + 30
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="{escape(title)}">',
           '<defs><marker id="arr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="#4e829b"/></marker></defs>',
           f'<rect width="{width}" height="{height}" fill="#f5f9fc" font-family="Arial, sans-serif"/>',
           f'<text x="{margin}" y="45" font-size="24" font-weight="700" fill="#17344d">{escape(title)}</text>',
           f'<text x="28" y="66" font-size="12" fill="#557086">{"Read each row left to right, then continue to the next row." if arrows else "Component map; see the accompanying source and SDD for actual data transfers."}</text>']
    n=0
    for ri,row in enumerate(rows):
        y=92+ri*(h+43)
        for ci,val in enumerate(row):
            x=margin+ci*(w+gap); n+=1
            out.append(card_svg(x,y,w,h,val,n))
            if arrows and not (branch and ri>0) and ci < len(row)-1:
                out.append(f'<path d="M{x+w+5} {y+h/2} H{x+w+gap-6}" stroke="#4e829b" stroke-width="2" marker-end="url(#arr)"/>')
        if arrows and ri < len(rows)-1 and not branch:
            lastx=margin+(len(row)-1)*(w+gap)
            nextx=margin
            out.append(f'<path d="M{lastx+w/2} {y+h+3} V{y+h+19} H{nextx+w/2} V{y+h+37}" fill="none" stroke="#4e829b" stroke-width="1.6" marker-end="url(#arr)"/>')
    out.append('</svg>')
    return '\n'.join(out)

def flow_mmd(title, rows, arrows=True, branch=False):
    out=[f'%% {title}', 'flowchart LR', '  classDef step fill:#ffffff,stroke:#9ab3c8,color:#172e45;']
    prev=None; n=0
    branch_from=None
    for ri,row in enumerate(rows):
        for val in row:
            n+=1; node=f'N{n}'; label=val.replace('|','<br/>').replace('"', "'")
            out.append(f'  {node}["{label}"]:::step')
            if prev and arrows and not (branch and ri>0): out.append(f'  {prev} --> {node}')
            elif branch and ri>0 and branch_from: out.append(f'  {branch_from} -.-> {node}')
            prev=node
        if branch and ri==0: branch_from=prev
    return '\n'.join(out)+'\n'

def seq_svg(title, actors, steps):
    col=190; left=110; top=92; row=38; width=left*2+col*(len(actors)-1); height=top+row*(len(steps)+1)+40
    out=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="{escape(title)}">',
         '<defs><marker id="a" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7" fill="#347c9c"/></marker></defs>',
         f'<rect width="{width}" height="{height}" fill="#f5f9fc"/><text x="28" y="42" font-size="23" font-weight="700" fill="#17344d">{escape(title)}</text>']
    for i,a in enumerate(actors):
        x=left+i*col
        out.append(f'<rect x="{x-75}" y="56" width="150" height="32" rx="8" fill="#14648b"/><text x="{x}" y="77" text-anchor="middle" font-size="13" font-weight="700" fill="white">{escape(a)}</text>')
        out.append(f'<path d="M{x} 90 V{height-25}" stroke="#abc2d1" stroke-dasharray="4 5"/>')
    for j,(src,dst,label) in enumerate(steps):
        y=top+j*row+20; x1=left+src*col; x2=left+dst*col
        if src==dst:
            out.append(f'<path d="M{x1} {y} h42 v15 h-42" fill="none" stroke="#347c9c" stroke-width="1.6" marker-end="url(#a)"/>')
            tx=x1+50
        else:
            end=x2-(9 if x2>x1 else -9)
            out.append(f'<path d="M{x1} {y} H{end}" stroke="#347c9c" stroke-width="1.8" marker-end="url(#a)"/>')
            tx=(x1+x2)/2
        label_lines=wrap(label,30)
        out.append(f'<rect x="{tx-81}" y="{y-17}" width="162" height="17" fill="#f5f9fc"/>')
        out.append(f'<text x="{tx}" y="{y-5}" text-anchor="middle" font-size="11" fill="#203b51">{escape(label_lines[0])}</text>')
    out.append('</svg>'); return '\n'.join(out)

def seq_mmd(title, actors, steps):
    out=[f'%% {title}', 'sequenceDiagram']
    for i,a in enumerate(actors): out.append(f'  participant A{i} as {a}')
    for s,d,label in steps: out.append(f'  A{s}->>A{d}: {label}')
    return '\n'.join(out)+'\n'

def er():
    title='SQLite schema and storage relationships'
    tables=[('history_entries',['id PK, created_at, app_id, app_name','mode, variation_label, input_language','output_language, original_text','result_text, action']),
            ('history_fts',['FTS4 index of original_text','and result_text from history','Maintained by SQL triggers']),
            ('usage_events',['id PK, created_at, app_id, mode','input_language, action, latency_ms','tokens_in, tokens_out, model, word_count','Independent; no foreign key'])]
    parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 430" width="1040" height="430" role="img" aria-label="SQLite schema">',
           '<rect width="1040" height="430" fill="#f5f9fc"/>',
           '<text x="30" y="43" font-family="Arial" font-size="24" font-weight="700" fill="#17344d">SQLite schema and storage relationships</text>',
           '<text x="30" y="67" font-family="Arial" font-size="14" fill="#52667a">Only history and FTS are synchronized. Usage events are independent.</text>']
    positions=[(30,95),(550,95),(30,275)]
    for (name,fields),(x,y) in zip(tables,positions):
        parts.append(f'<rect x="{x}" y="{y}" width="460" height="145" rx="12" fill="white" stroke="#9ab3c8" stroke-width="2"/>')
        parts.append(f'<text x="{x+16}" y="{y+30}" font-family="Arial" font-size="19" font-weight="700" fill="#174f71">{name}</text>')
        for i,line in enumerate(fields): parts.append(f'<text x="{x+16}" y="{y+54+i*20}" font-family="Consolas,monospace" font-size="13" fill="#324c60">{escape(line)}</text>')
    parts.append('<path d="M490 165 H535" stroke="#347c9c" stroke-width="2" marker-end="url(#arr)"/>')
    parts.append('<defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8" fill="#347c9c"/></marker></defs>')
    parts.append('<text x="495" y="151" font-family="Arial" font-size="12" fill="#347c9c">triggers</text></svg>')
    svg='\n'.join(parts)
    mmd='''%% SQLite schema: FTS4 is synchronized by triggers; no foreign keys.
erDiagram
  history_entries {
    string id PK
    integer created_at
    string app_id
    string app_name
    string mode
    string variation_label
    string input_language
    string output_language
    string original_text
    string result_text
    string action
  }
  history_fts {
    string original_text
    string result_text
  }
  usage_events {
    string id PK
    integer created_at
    string app_id
    string mode
    string input_language
    string action
    integer latency_ms
    integer tokens_in
    integer tokens_out
    string model
    integer word_count
  }
  history_entries ||--|| history_fts : "synchronized by triggers"
'''
    return svg,mmd

def recording():
    rows=[["Idle|microphone inactive", "Preparing|permission and target", "Listening|hold, toggle or Lock", "Stopping|release, Stop or cap"],
          ["Transcribing|cloud speech route", "Improving|optional writing route", "Inserting|only if authorized", "Review|Copy or confirm retry"],
          ["Completed|resources released", "Cancelled|short tap / policy / target", "Error|device, worklet or service"]]
    svg=flow_svg('Recording lifecycle',rows,False).replace('Component map; see the accompanying source and SDD for actual data transfers.','State map; transitions and cleanup paths are defined in the editable source.')
    mmd='''%% Recording lifecycle, including terminal cleanup paths
stateDiagram-v2
  [*] --> Idle
  Idle --> Preparing: manual, hold or toggle
  Preparing --> Listening: permission and target valid
  Listening --> Listening: Lock changes release behavior
  Listening --> Stopping: held release, Stop, second toggle or cap
  Listening --> Error: device or processor fault
  Listening --> Cancelled: explicit Cancel
  Stopping --> Transcribing: bounded audio available
  Transcribing --> Improving: optional conversion
  Transcribing --> Inserting: original output, authorized
  Transcribing --> Review: copy fallback
  Improving --> Inserting: authorized and target valid
  Improving --> Review: fallback
  Inserting --> Completed: guarded insertion succeeds
  Inserting --> Review: target stale or unsupported
  Review --> Completed: copy or close
  Preparing --> Cancelled: denied or short tap
  Listening --> Cancelled: policy or target changes
  Stopping --> Cancelled: empty audio
  Transcribing --> Review: partial result or limit
  Review --> Transcribing: confirmed retry of eligible gaps
  Review --> Cancelled: discard or expiry
  Transcribing --> Error: unrecoverable provider failure
  Improving --> Error: provider or validation failure
  Cancelled --> Idle: cleanup
  Error --> Idle: cleanup
  Completed --> Idle: cleanup
'''
    return svg,mmd

def main():
    for name,(title,rows) in FLOWS.items():
        arrows=name not in MAPS
        branch=name.startswith('workflow-')
        (OUT/f'{name}.svg').write_text(flow_svg(title,rows,arrows,branch),encoding='utf-8')
        (OUT/f'{name}.mmd').write_text(flow_mmd(title,rows,arrows,branch),encoding='utf-8')
    for name,(title,actors,steps) in SEQUENCES.items():
        (OUT/f'{name}.svg').write_text(seq_svg(title,actors,steps),encoding='utf-8')
        (OUT/f'{name}.mmd').write_text(seq_mmd(title,actors,steps),encoding='utf-8')
    for name,func in [('database-er',er),('recording-state',recording)]:
        svg,mmd=func(); (OUT/f'{name}.svg').write_text(svg,encoding='utf-8'); (OUT/f'{name}.mmd').write_text(mmd,encoding='utf-8')
    print(f'Wrote {len(FLOWS)+len(SEQUENCES)+2} Mermaid sources and SVG exports')

if __name__=='__main__': main()
