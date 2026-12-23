// Disposable profile. The server serves only the local fixture and takes no user input.
const { spawn, execFile, execFileSync } = require("node:child_process");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve, basename } = require("node:path");
const surfaces = require("./surfaces.cjs");
const browser = process.argv[2];
const executable = {
  firefox: "C:/Program Files/Mozilla Firefox/firefox.exe",
  chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  msedge: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
}[browser];
if (!executable) throw Error("Choose firefox, chrome or msedge");
const profile = mkdtempSync(join(tmpdir(), "typeease-browser-"));
console.log(basename(profile));
const probe = resolve("tests/editors/NativeProbe/bin/Debug/net10.0-windows/win-x64/TypeEase.Agent.Tests.exe");
const names = ["empty","populated","editable","nested","multiline","message","prompt","single","password","readonly"];
const prefix = "/" + require("node:crypto").randomUUID() + "/";
let testPid, child, index = 0, busy = false;
function close() {
  if (server.listening === false) return;
  clearTimeout(timer);
  server.close();
  server.closeAllConnections();
  if (browser === "firefox" && testPid && testPid !== child.pid) {
    execFileSync("powershell.exe",["-NoProfile","-Command",`$p=Get-Process -Id ${testPid} -ErrorAction SilentlyContinue; if ($p.ProcessName -eq 'firefox' -and ((Get-Date)-$p.StartTime).TotalSeconds -lt 45) { $p.CloseMainWindow() }`],{windowsHide:true});
  }
  if (child && child.exitCode === null && !child.killed) child.kill();
}
const timer = setTimeout(close,35000);
const server = require("node:http").createServer((req,res) => {
  const name = names[index];
  const path = prefix + name;
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'");
  if (req.url === path) {
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
    return res.end('<!doctype html><h1>Disposable local editor</h1>'+surfaces[name]+
      `<script>setTimeout(async()=>{const r=await fetch(location.pathname+"/ready?focused="+(document.hasFocus() && document.activeElement.matches("[autofocus]")));if(r.ok)location.replace(await r.text())},${index===0 ? 4200 : 950})</script>`);
  }
  if (busy || ![path+"/ready?focused=true",path+"/ready?focused=false"].includes(req.url)) { res.writeHead(404); return res.end(); }
  busy = true;
  if (!index) {
    testPid = child.pid;
    if (browser === "firefox") {
      const id = basename(profile);
      if (!/^typeease-browser-[a-zA-Z0-9_-]+$/.test(id)) return close();
      const query = `Get-CimInstance Win32_Process -Filter "Name='firefox.exe' AND CommandLine LIKE '%${id}%'" -Property ProcessId | ForEach-Object {Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue} | Where-Object MainWindowHandle | Select-Object -ExpandProperty Id`;
      const answer = execFileSync("powershell.exe",["-NoProfile","-Command",query],{windowsHide:true}).toString().trim();
      if (!/^\d+$/.test(answer)) return close();
      testPid = Number(answer);
    }
    try { console.log(execFileSync(probe,[String(testPid),browser+".exe","start"],{windowsHide:true}).toString().trim()); }
    catch { console.log("fixture window unavailable"); }
  }
  execFile(probe,[String(testPid),browser+".exe"],{windowsHide:true,timeout:4000},(error,stdout)=>{
    console.log(name,req.url.endsWith("true") ? "editor":"unfocused",error?"probe-error":stdout.trim());
    busy = false;
    if (++index === names.length) return close();
    res.end(prefix+names[index]);
  });
});
server.listen(0,"127.0.0.1",()=>{
  const url = "http://127.0.0.1:"+server.address().port+prefix+names[0];
  if (browser==="firefox") writeFileSync(join(profile,"user.js"),
    'user_pref("browser.shell.checkDefaultBrowser",false);\nuser_pref("browser.aboutwelcome.enabled",false);\n');
  child = spawn(executable,browser==="firefox"?
    ["-no-remote","-profile",profile,"-url",url]:
    ["--user-data-dir="+profile,"--no-first-run","--no-default-browser-check","--disable-background-networking",
     "--disable-sync","--force-renderer-accessibility","--app="+url],{stdio:"ignore",env:{...process.env,MOZ_LAUNCHER_PROCESS:"0"}});
  if (browser !== "firefox") child.on("exit",close);
});
