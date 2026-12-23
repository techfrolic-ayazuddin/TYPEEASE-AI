// Fixture only. Never attach to external pages or use a system paste.
const { app, BrowserWindow } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const assert = require("node:assert/strict");
app.setPath("userData", mkdtempSync(join(tmpdir(), "typeease-editor-")));
console.log(require("node:path").basename(app.getPath("userData")));
app.commandLine.appendSwitch("disable-background-networking");
async function check() {
  await app.whenReady();
  const win = new BrowserWindow({show:false,width:740,height:750,webPreferences:{
    sandbox:true,contextIsolation:true,partition:"fixture",backgroundThrottling:false,
  }});
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  wc.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith("file:") && !d.url.startsWith("about:")}));
  wc.on("will-navigate",e=>e.preventDefault());
  wc.setWindowOpenHandler(()=>({action:"deny"}));
  const run = expr=>wc.executeJavaScript(expr);
  await wc.loadFile(join(__dirname,"fixture.html"));
  await run('('+function init(){
    window.arm=(id,start,end)=>{
      const root=document.getElementById(id);
      const el=id==="frame"?root.contentDocument.querySelector("textarea"):root;
      if(el.disabled || el.readOnly || !el.getClientRects().length || ["password","hidden"].includes(el.type))return false;
      el.focus();
      const doc=el.ownerDocument;
      const read=()=>el.value??el.textContent;
      const before=read();
      const selection=doc.getSelection();
      if(el.isContentEditable)selection.collapse(el.querySelector("i,b").firstChild,start);
      else el.setSelectionRange(start,end);
      const node=selection.anchorNode;
      window.valid=()=>el.isConnected && document.activeElement===root && doc.activeElement===el &&
        read()===before && (el.isContentEditable ? selection.anchorNode===node && selection.isCollapsed &&
          el.contains(node) && selection.anchorOffset===start : el.selectionStart===start && el.selectionEnd===end);
      window.read=read;
      window.undoEdit=()=>doc.execCommand("undo");
      return window.valid();
    };
  }.toString()+')()');
  for(const id of ["readonly","disabled","password","hidden"])assert.equal(await run('arm("'+id+'",0,0)'),false);
  const text="कल 12 kal 🙂 اردو";
  for(const [id,start,end] of [["empty",0,0],["existing",0,0],["existing",3,3],["existing",6,6],
    ["existing",2,5],["search",2,2],["rich",1,1],["nested",2,2],["body",4,4],["frame",0,0]]){
    assert(await run('arm("'+id+'",'+start+','+end+')'),id);
    const before=await run("read()");
    const value=id==="body"?text+"\n\n  fn(42)\nhttps://example.org":text;
    await wc.insertText(value);
    assert.equal(await run("read()"),before.slice(0,start)+value+before.slice(end),id);
    if(id==="body") writeFileSync(process.argv.includes("--j2") ? "out/j2-editor.png" : "docs/future/15H-editor.png",(await wc.capturePage()).toPNG());
    assert(await run("undoEdit()"),id);
    assert.equal(await run("read()"),before,id);
    console.log(id,start,end,"write+undo");
  }
  for(const mutation of ['empty.focus()','existing.setSelectionRange(1,1)','existing.replaceWith(existing.cloneNode(true))']){
    assert(await run('arm("existing",0,0)'));
    assert.equal(await run(mutation+';valid()'),false);
  }
  assert(await run('arm("existing",0,0)'));
  await wc.loadFile(join(__dirname,"fixture.html"));
  assert.equal(await run("typeof window.valid"),"undefined");
  console.log("10 write+undo and 8 guarded cases passed");
  win.destroy();
}
check().then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1)});
