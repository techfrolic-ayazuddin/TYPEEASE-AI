// Run only on an idle desktop. Fixed text, temporary local page, no Enter or paste.
const { app, BrowserWindow, session } = require('electron')
const { execFile } = require('node:child_process')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const surfaces = require('./surfaces.cjs')
surfaces.grouped='<div role="textbox" contenteditable autofocus aria-multiline="true"><p role="group" aria-label="paragraph"><br></p></div>'
surfaces.paragraph=surfaces.grouped.replace('<br>', 'Draft')
surfaces.trailing=surfaces.grouped.replace('<br>', 'Draft<br>')
// Chat composers draw their hint with generated CSS text and drop it on first input.
const hint='<style>.blank::before{content:"Type a message";color:#777}</style><div role="textbox" contenteditable autofocus aria-multiline="true" oninput="this.firstElementChild.className=this.textContent?\'\':\'blank\'">'
surfaces.placeholder=hint+'<p class="blank"><br></p></div>'
// The same words as real user text must stay.
surfaces.lookalike=hint.replace(/ oninput=".*"/,'')+'<p>Type a message</p></div>'
surfaces.between='<div role="textbox" contenteditable autofocus aria-multiline="true"><p>One</p><p><br></p><p>Two</p></div>'
surfaces.leading=surfaces.between.replace('<p><br></p>','')
surfaces.mention='<div role="textbox" contenteditable autofocus aria-multiline="true"><p><span class="chip" contenteditable="false">@Sam</span> hi</p></div>'
surfaces.chip=surfaces.mention.replace(' hi','<br>')
// A real trailing space, as left by someone who types a word and then dictates.
surfaces.spaced=surfaces.grouped.replace('<br>','Hello')
surfaces.inactive='<div tabindex="0" autofocus aria-multiline="true">Static</div>'
surfaces.fake='<div role="group" tabindex="0" autofocus aria-multiline="true">Static</div>'
const probe = join(__dirname, 'NativeProbe/bin/Debug/net10.0-windows/win-x64/TypeEase.Agent.Tests.exe')
app.setPath('userData', mkdtempSync(join(tmpdir(), 'typeease-ui-test-')))
app.commandLine.appendSwitch('force-renderer-accessibility')
app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*','https://*/*'] }, (_d, done) => done({cancel:true}))
  const win = new BrowserWindow({width:520,height:280,webPreferences:{sandbox:true,contextIsolation:true}})
  const wc = win.webContents
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE().toString()
  let failed = 0
  for (const name of process.argv.length > 2 ? process.argv.slice(2).filter(name => name !== 'moved') : ['placeholder','lookalike','leading','between','mention','chip','spaced','grouped','paragraph','trailing','empty','single','editable','message','populated','draft','readonly','password','inactive','fake']) {
    const html = '<title>TypeEase disposable input check</title>' + surfaces[name].replace('Example','')
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await wait(500)
    if (!win.isFocused() || !await wc.executeJavaScript('document.activeElement.hasAttribute("autofocus")')) throw Error('fixture lost focus')
    const value = () => wc.executeJavaScript('document.activeElement.value ?? [...document.activeElement.childNodes].map(n => n.textContent).join("\\n").replaceAll("\\u00a0", " ")')
    if (['populated','draft','paragraph'].includes(name)) await wc.executeJavaScript(`
      { const el=document.activeElement; if(el.setSelectionRange)el.setSelectionRange(0,0);else getSelection().collapse(el.firstChild,0); }
    `)
    if (name === 'trailing') await wc.executeJavaScript(`
      {const leaf=document.activeElement.firstChild.firstChild; getSelection().collapse(leaf,leaf.length);}
    `)
    const place = {lookalike:'0,"end"',leading:'0,"end"',between:'1,0',mention:'0,"end"',chip:'0,1',spaced:'0,"end"'}[name]
    if (place) await wc.executeJavaScript(`
      {const at=(block,offset)=>{const el=document.activeElement.children[block],leaf=el.lastChild;
        if(offset==='end')getSelection().collapse(leaf,leaf.length);else getSelection().collapse(el,offset)};at(${place});}
    `)
    if (name === 'spaced') { wc.sendInputEvent({type:'char',keyCode:' '}); await wait(120) }
    const before = await value()
    const result = await new Promise((resolve,reject) => {
      const child = execFile(probe,[String(process.pid),'electron.exe'],{
        env:{...process.env,TYPEEASE_TEST_INPUT_WINDOW:hwnd},timeout:5000,windowsHide:true
      },(err,stdout) => {
        if (err || !stdout.trim().startsWith('{')) return reject(Error('fixture unavailable ' + (err?.code ?? 'focus')))
        resolve(JSON.parse(stdout))
      })
      child.stdin.end(win.isFocused() ? 'type-fixed-sample\n' : '')
    })
    if (!win.isFocused()) throw Error('focus changed')
    const blocked = ['readonly','password','inactive','fake'].includes(name)
    const text = result.text ?? ''
    const expected = blocked ? before : {trailing:before + text,lookalike:before + text,mention:before + text,chip:before + text,spaced:before + text,
      leading:`One${text}\nTwo`,between:`One\n${text}\nTwo`}[name] ?? text + before
    const spaced = blocked || text === ({trailing:' Blue seven',lookalike:' Blue seven',mention:' Blue seven',chip:' Blue seven',leading:' Blue seven',
      paragraph:'Blue seven ',draft:'Blue seven ',populated:'Blue seven '}[name] ?? 'Blue seven')
    const exact = spaced && await value() === expected
    if (!blocked && exact) wc.undo()
    await wait(120)
    // Chromium groups the fixture's own space keystroke with the following input.
    const restored = [before, ...(name === 'spaced' ? ['Hello'] : [])].includes(await value())
    console.log(name, JSON.stringify({...result,exact,restored}))
    if (!exact || !restored || result.inserted === blocked) failed++
  }
  // Move focus to a second window of this process while a long sample is still being typed.
  if (process.argv.length < 3 || process.argv.includes('moved')) {
    const page = '<title>TypeEase disposable input check</title><textarea autofocus></textarea>'
    const other = new BrowserWindow({width:420,height:220,x:40,y:160,webPreferences:{sandbox:true,contextIsolation:true}})
    await other.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page))
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page))
    win.focus()
    await wait(500)
    if (!win.isFocused()) throw Error('fixture lost focus')
    const read = target => target.webContents.executeJavaScript('document.querySelector("textarea").value')
    const typing = new Promise((resolve,reject) => {
      const child = execFile(probe,[String(process.pid),'electron.exe'],{
        env:{...process.env,TYPEEASE_TEST_INPUT_WINDOW:hwnd},timeout:12000,windowsHide:true
      },(err,stdout) => err || !stdout.trim().startsWith('{') ? reject(Error('fixture unavailable')) : resolve(JSON.parse(stdout)))
      child.stdin.end('type-long-sample\n')
    })
    const end = Date.now() + 5000
    while ((await read(win)).length < 60 && Date.now() < end) await wait(5)
    other.focus()
    const result = await typing
    await wait(200)
    const kept = (await read(win)).length, leaked = (await read(other)).length
    console.log('moved', JSON.stringify({reason:result.reason,inserted:result.inserted,kept,leaked}))
    // One guarded step can already be queued when focus moves.
    if (result.inserted || result.reason !== 'input-interrupted' || kept < 60 || leaked > 16) failed++
  }
  app.exit(failed ? 1 : 0)
}).catch(error => {console.error(error.message);app.exit(2)})
