"""Export the canonical SDD Markdown to a print HTML and PDF.

Run from the repository root: python docs/export_sdd.py
Requires an installed Microsoft Edge; no Python packages or network services.
The HTML is kept alongside the PDF to make print layout review/re-export easy.
"""

from pathlib import Path
from html import escape
import re
import subprocess
import tempfile

DOCS = Path(__file__).resolve().parent
SOURCE = DOCS / 'SDD.md'
HTML = DOCS / 'TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.print.html'
PDF = DOCS / 'TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf'
EDGE = Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')

def inline(s):
    s=escape(s)
    s=re.sub(r'!\[([^\]]*)\]\(([^)]+)\)',lambda m: f'<figure><img src="{m.group(2)}" alt="{m.group(1)}"><figcaption>{m.group(1)}</figcaption></figure>',s)
    # Keep chapter and public HTTPS links interactive. Render relative links as text
    # so browser print output does not expose local file paths.
    s=re.sub(r'\[([^\]]+)\]\(([^)]+)\)',lambda m: f'<a href="{m.group(2)}">{m.group(1)}</a>' if m.group(2).startswith(('#', 'https://')) else f'<span class="doclink">{m.group(1)}</span>',s)
    s=re.sub(r'`([^`]+)`',lambda m: f'<code>{m.group(1)}</code>',s)
    s=re.sub(r'\*\*([^*]+)\*\*',r'<strong>\1</strong>',s)
    s=re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)',r'<em>\1</em>',s)
    return s

def slug(s):
    s=re.sub(r'<[^>]+>','',s).lower()
    return re.sub(r'[^a-z0-9]+','-',s).strip('-')

def convert(source):
    out=[]; para=[]; table=[]; fence=[]; in_fence=False; list_items=[]; list_kind=None
    def flush_para():
        if para:
            out.append('<p>'+inline(' '.join(para))+'</p>'); para.clear()
    def flush_table():
        if table:
            out.append('<table>')
            for i,row in enumerate(table):
                if i==1 and all(re.fullmatch(r'\s*:?-+:?\s*',c) for c in row): continue
                tag='th' if i==0 else 'td'
                out.append('<tr>'+''.join(f'<{tag}>{inline(c.strip())}</{tag}>' for c in row)+'</tr>')
            out.append('</table>'); table.clear()
    def flush_list():
        nonlocal list_kind
        if list_items:
            out.append(f'<{list_kind}>'+''.join(f'<li>{inline(i)}</li>' for i in list_items)+f'</{list_kind}>'); list_items.clear(); list_kind=None
    for line in source.splitlines():
        if line.startswith('```'):
            flush_para(); flush_table(); flush_list()
            if in_fence: out.append('<pre>'+escape('\n'.join(fence))+'</pre>'); fence=[]; in_fence=False
            else: in_fence=True
            continue
        if in_fence: fence.append(line); continue
        if not line.strip(): flush_para(); flush_table(); flush_list(); continue
        if line.startswith('|') and line.endswith('|'):
            flush_para(); flush_list(); table.append(line.strip('|').split('|')); continue
        flush_table()
        if re.match(r'^\s*[-*] ',line):
            flush_para()
            if list_kind and list_kind!='ul': flush_list()
            list_kind='ul'; list_items.append(re.sub(r'^\s*[-*] ','',line)); continue
        if re.match(r'^\s*\d+\. ',line):
            flush_para()
            if list_kind and list_kind!='ol': flush_list()
            list_kind='ol'; list_items.append(re.sub(r'^\s*\d+\. ','',line)); continue
        flush_list()
        m=re.match(r'^(#{1,4})\s+(.+)$',line)
        if m:
            flush_para(); level=len(m.group(1)); title=m.group(2); out.append(f'<h{level} id="{slug(title)}">{inline(title)}</h{level}>'); continue
        if line.startswith('!['):
            flush_para(); out.append(inline(line)); continue
        para.append(line.strip())
    flush_para(); flush_table(); flush_list()
    return '\n'.join(out)

CSS='''
@page { size: A4; margin: 18mm 16mm 19mm; @bottom-center { content: counter(page); font: 9pt Arial; color:#607587; } }
html { font: 10.5pt/1.5 Arial, sans-serif; color:#203247; }
body { max-width: 100%; margin:0; }
h1 { font-size:29pt; color:#123b58; margin:0 0 7mm; }
h2 { font-size:17pt; color:#135a7c; border-bottom:1px solid #b3c9d8; padding-bottom:2mm; margin:12mm 0 4mm; break-after:avoid; }
h2[id^="1-"] { break-before:page; }
h3 { font-size:12pt; color:#174f71; margin:7mm 0 2mm; break-after:avoid; }
p { margin:0 0 3.5mm; orphans:3; widows:3; }
table { border-collapse:collapse; width:100%; font-size:8.5pt; margin:3mm 0 6mm; break-inside:auto; }
tr { break-inside:avoid; }
th, td { border:1px solid #b8cbd7; padding:1.4mm 2mm; vertical-align:top; }
th { background:#eaf3f8; text-align:left; color:#173d58; }
figure { margin:4mm 0 6mm; text-align:center; break-inside:avoid; }
figure img { max-width:100%; max-height:205mm; object-fit:contain; }
figcaption { font-size:8pt; color:#5b7184; margin-top:1.5mm; }
code { font:8.5pt Consolas, monospace; background:#edf3f6; padding:0 .7mm; overflow-wrap:anywhere; }
pre { font:8pt/1.3 Consolas, monospace; background:#f2f6f8; padding:3mm; white-space:pre-wrap; break-inside:avoid; }
a { color:#156489; text-decoration:none; }
.doclink { color:#156489; }
ul { margin:0 0 3mm; padding-left:6mm; }
ol { margin:0 0 3mm; padding-left:7mm; columns:2; column-gap:8mm; font-size:9pt; }
li { margin-bottom:1mm; }
'''

def main():
    body=convert(SOURCE.read_text(encoding='utf-8'))
    HTML.write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>TypeEase AI — Software Design Document</title><style>'+CSS+'</style></head><body>'+body+'</body></html>',encoding='utf-8')
    if not EDGE.exists(): raise SystemExit('Edge not found; keep Markdown and print HTML, or change EDGE in this script.')
    with tempfile.TemporaryDirectory(prefix='typeease-sdd-edge-') as profile:
        cmd=[str(EDGE),'--headless=new','--disable-gpu','--disable-features=Vulkan,UseSkiaRenderer','--no-first-run','--disable-extensions','--no-pdf-header-footer',f'--user-data-dir={profile}',f'--print-to-pdf={PDF}',HTML.as_uri()]
        p=subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180)
    if p.returncode or not PDF.exists() or PDF.read_bytes()[:4]!=b'%PDF':
        raise SystemExit(f'PDF export failed: {p.returncode} {p.stderr.decode(errors="replace")[-500:]}')
    print(f'Created {PDF.name} ({PDF.stat().st_size:,} bytes) from {SOURCE.name}')

if __name__=='__main__': main()
