/** Actual packaged windows, isolated profile; no microphone/clipboard/provider requests. */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const root = process.cwd();
const dest = path.join(root, 'docs/evidence/STAGE-13B');
fs.mkdirSync(dest, {recursive:true});
const port = 19673;
const env = {...process.env};
delete env.NODE_OPTIONS;
delete env.ELECTRON_RUN_AS_NODE;
const child = cp.spawn(process.env.TYPEEASE_QA_EXECUTABLE || path.join(root,'release/win-unpacked/TypeEase AI.exe'),
  [`--inspect-brk=127.0.0.1:${port}`, '--force-device-scale-factor=1'],
  {cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
const log=fs.createWriteStream(path.join(dest,'runtime.log'));
child.stdout.pipe(log);child.stderr.pipe(log);
const exited=new Promise(r=>child.on('exit',r));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function setup() {
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
  const {app,net,BrowserWindow}=require('electron');
  const dest=path.resolve('docs/evidence/STAGE-13B');
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'typeease13b-qa-'));
  app.setPath('userData',profile);
  // Only these safety overrides are pre-seeded. No owner profile is read or copied.
  fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({version:5,
    selection:{enabled:false,hotkeyEnabled:false},voice:{enabled:false},appearance:{reduceMotion:true}}));
  const report={packaged:app.isPackaged,networkCalls:0,startupWrites:0,errors:[],captures:[],profile};
  net.fetch=async()=>{report.networkCalls++;throw Error('QA network blocked');};
  app.setLoginItemSettings=()=>{report.startupWrites++;throw Error('QA startup write blocked');};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const store=()=>fs.writeFileSync(path.join(dest,'fresh-profile.json'),JSON.stringify(report,null,2));
  let running=false;
  const timeout=setTimeout(()=>{report.errors.push('timeout');store();app.quit();},180000);
  app.on('browser-window-created',(_event,win)=>{
    win.webContents.once('did-finish-load',()=>{
      if(running||!win.webContents.getURL().includes('/main/'))return;
      running=true;
      setTimeout(async()=>{
        const js=code=>win.webContents.executeJavaScript(code,true);
        const change=async(key,value)=>{await js(`window.electronAPI.settings.set(${JSON.stringify({path:key,value})})`);await wait(200);};
        const navigate=async(screen,section)=>{win.webContents.send('app:navigate',{screen,section});await wait(350);};
        const shot=async(group)=>{
          const frame=report.captures.filter(c=>c.group===group).length;
          const name=`${group}-${frame}.png`;
          await wait(250);
          fs.writeFileSync(path.join(dest,name),(await win.webContents.capturePage()).toPNG());
          report.captures.push({group,name});
        };
        try{
          assert(app.isPackaged);
          const state=await js('window.electronAPI.ai.getState()');
          const statuses=Object.values(state.statuses);
          report.providerCount=statuses.length;
          report.allProvidersUnconfigured=statuses.every(s=>!s.configured&&!s.maskedKey&&s.connection==='not-configured');
          assert(statuses.length>=10&&report.allProvidersUnconfigured);
          const settings=await js('window.electronAPI.settings.get()');
          const history=await js('window.electronAPI.history.list({limit:10,offset:0})');
          report.emptyHistory=history.entries.length===0;
          report.emptyDictionary=settings.writingStyle.dictionary.length===0;
          report.emptyInstructions=settings.writingStyle.instructions==='';
          report.styleOff=!settings.writingStyle.enabled;
          report.voiceOff=!settings.voice.enabled&&!settings.voice.autoInsert;
          report.transcriptionProvidersUnconfigured=['openai','groq'].every(id=>!statuses.find(s=>s.id===id).configured);
          report.defaultProvider=settings.ai.activeProvider;
          report.defaultRetention=settings.privacy.historyRetention;
          report.noSecretFile=!fs.existsSync(path.join(profile,'secrets.json'));
          assert(report.emptyHistory&&report.emptyDictionary&&report.emptyInstructions&&report.styleOff&&report.voiceOff&&report.transcriptionProvidersUnconfigured&&report.noSecretFile);
          win.unmaximize();win.setSize(1100,760);win.show();
          await navigate('settings','ai');await shot('ai-providers');
          for(const provider of ['groq','xai','openai']) {
            if(!state.providers.some(p=>p.id===provider))continue;
            await js(`window.electronAPI.ai.setActive(${JSON.stringify(provider)})`);await wait(300);await shot('ai-providers');
          }
          await navigate('settings','apps');await shot('selected-apps');
          await change('apps.selectedApps',['notepad.exe']);await change('apps.restrictToSelected',true);await shot('selected-apps');
          await change('apps.globalWritingMode','friendly');await shot('per-app-modes');
          await change('apps.defaultWritingModes',{process:'notepad.exe',mode:'professional'});
          await js(`(()=>{const e=document.querySelector('input[aria-label="Application executable for writing preference"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'notepad.exe');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));e.scrollIntoView({block:'center'});})()`);await shot('per-app-modes');
          await navigate('settings','writing-style');await shot('personalization');
          await change('writingStyle',{...settings.writingStyle,enabled:true,tone:'friendly',length:'concise',instructions:'Use short sentences.',dictionary:['TypeEaseAI']});
          await navigate('settings','general');await navigate('settings','writing-style');await shot('personalization');
          await js(`document.querySelector('textarea').scrollIntoView({block:'center'})`);await shot('personalization');
          await js(`Array.from(document.querySelectorAll('h2,h3')).find(e=>e.textContent.trim()==='Personal dictionary').scrollIntoView({block:'center'})`);await shot('personalization');
          await navigate('settings','shortcuts');await shot('voice-settings');
          await js(`document.querySelector('select[id$="-spoken"]').scrollIntoView({block:'center'})`);await shot('voice-settings');
          await change('voice',{...settings.voice,language:'en',output:'hi',mode:'original'});await shot('voice-settings');
          await navigate('settings','privacy');await shot('privacy');
          await change('privacy.keepHistory',false);await change('privacy.historyRetention','30d');await shot('privacy');
          await navigate('history');await shot('history-dashboard');
          await navigate('dashboard');await shot('history-dashboard');
          await navigate('settings','appearance');await shot('themes');
          await change('appearance.theme','light');await shot('themes');
          await change('appearance.theme','system');await shot('themes');
          await change('appearance.theme','dark');
          await navigate('settings','general');await shot('installation-policy');
          await navigate('settings','about');await shot('installation-policy');
          // The installed popup itself renders deterministic presentation states.
          // This bypasses capture, controller and AI; it never claims end-to-end generation or Apply.
          win.hide();
          const popup=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/popup/'));
          assert(popup);
          const source=fs.readFileSync(path.resolve('src/shared/popup/types.ts'),'utf8');
          const literal=source.match(/export const INITIAL_POPUP_STATE: PopupState = (\{[\s\S]*?\n\});/)[1];
          const base=require('node:vm').runInNewContext('('+literal+')');
          popup.setBounds({x:100,y:100,width:430,height:450});popup.showInactive();
          const samples=[
            ['improve-writing','improve','i has sent teh file to the team.','I sent the file to the team.'],
            ['fix-grammar','grammar','She go to the meeting yesterday.','She went to the meeting yesterday.'],
            ['professional','professional','Send me that file soon please.','Please send me the file when you have a moment.'],
            ['friendly','friendly','Your request has been received today.','Thanks! I received your request today.'],
            ['simplify','simplify','Please commence the review process today.','Please start the review today.'],
            ['shorten','shorten','I am writing to let you know that the draft is ready.','The draft is ready.'],
            ['rewrite','rewrite','We will discuss the proposal tomorrow.','Tomorrow, we will review the proposal together.'],
            ['expand','expand','The meeting starts at three today.','The meeting starts at three today. Please bring your project notes.'],
            ['change-tone','change-tone','Please fix the document before Friday.','Could you please update the document before Friday?'],
            ['more-variations','improve','The project draft is ready for review.','The project draft is ready for your review.'],
            ['custom-instructions','custom-instructions','The team finished the project today.','The project is complete. The team finished today.'],
            ['smart-reply','smart-reply','Can we meet on Friday afternoon?','Friday afternoon works for me. What time suits you?'],
            ['summarize','summarize','The meeting is Friday. We will review the draft and assign next steps.','Friday: review the draft and assign next steps.'],
            ['explain','explain','The service p95 latency is 34 milliseconds.','95% of requests finish in 34 milliseconds or less.'],
            ['translation','improve','The meeting starts tomorrow morning.','बैठक कल सुबह शुरू होगी।'],
            ['transliteration','transliterate','कल सुबह बैठक होगी।','Kal subah baithak hogi.'],
          ];
          for(const [group,mode,original,output] of samples) {
            const content=['smart-reply','summarize','explain'].includes(mode);
            const state={...base,sessionId:1,visible:true,phase:'result',original,output,mode,
              inputLanguage:'en',inputScript:'latin',languageUncertain:false,selectionValid:false,
              readOnly:content,contentSubtype:content?({ 'smart-reply':'professional',summarize:'short',explain:'simple' })[mode]:null,
              outputLanguage:group==='translation'?'hi':'same',
              transliterationDirection:mode==='transliterate'?'hi-deva-to-latin':null,
              customInstruction:mode==='custom-instructions'?'Use short sentences.':'',
              note:'Mock response — UI preview only',reduceMotion:true,maxCardHeight:500};
            const capture=async(patch,dropdown=false)=>{
              popup.webContents.send('popup:state',{...state,...patch});await wait(280);
              if(dropdown) { await popup.webContents.executeJavaScript(`document.querySelector('button[aria-label^="Output language:"]').click()`);await wait(150); }
              const name=`${group}-${report.captures.filter(c=>c.group===group).length}.png`;
              fs.writeFileSync(path.join(dest,name),(await popup.webContents.capturePage({x:0,y:0,width:430,height:360})).toPNG());
              report.captures.push({group,name,mocked:true,scope:'renderer state only; no capture, AI request, Apply or clipboard operation'});
              if(dropdown) await popup.webContents.executeJavaScript(`document.querySelector('button[aria-label^="Output language:"]').click()`);
            };
            await capture({showChanges:!content});await capture({showChanges:false});
            if(group==='improve-writing') {
              await capture({},true);
              await capture({outputLanguage:'hi',output:'मैंने टीम को फ़ाइल भेज दी।'});
              await capture({outputLanguage:'en'});
            }
            if(group==='smart-reply') await capture({contentSubtype:'friendly',output:'Friday sounds good! What time works for you?'});
            if(group==='transliteration') await capture({original:'kal subah baithak hogi',output:'कल सुबह बैठक होगी।',transliterationDirection:'hi-latin-to-deva'});
            if(group==='more-variations') await capture({alternatives:[{id:'variation-1',label:'Clear and concise'},{id:'variation-2',label:'Friendly update'}],alternativesStatus:'ready',selectedAlternative:'variation-2',output:'Good news! The draft is ready for your review.'});
          }
          popup.hide();
          assert.equal(report.networkCalls,0);assert.equal(report.startupWrites,0);
          report.passed=true;
        }catch(e){report.errors.push(String(e));}
        clearTimeout(timeout);store();app.quit();
      },1300);
    });
  });
  app.on('will-quit',()=>{report.gracefulQuit=true;store();});
}
(async()=>{
  let target;
  for(let i=0;i<150;i++) {try{target=(await(await fetch(`http://127.0.0.1:${port}/json/list`)).json())[0];break;}catch{await wait(100);}}
  if(!target)throw Error('Packaged inspector unavailable');
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0,onPause;
  const pending=new Map(),paused=new Promise(r=>onPause=r);
  ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}else if(m.method==='Debugger.paused')onPause(m.params);};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Debugger.enable');await send('Runtime.runIfWaitingForDebugger');
  const pause=await paused;
  const result=await send('Debugger.evaluateOnCallFrame',{callFrameId:pause.callFrames[0].callFrameId,expression:`(${setup.toString()})()`,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  await send('Debugger.resume');ws.close();
  const code=await exited;
  const report=JSON.parse(fs.readFileSync(path.join(dest,'fresh-profile.json'),'utf8'));
  console.log(JSON.stringify({...report,profile:'isolated temporary profile',captures:report.captures.length},null,2));
  if(code!==0||!report.passed)process.exitCode=1;
})().catch(e=>{console.error(e);child.kill();process.exitCode=1;});
