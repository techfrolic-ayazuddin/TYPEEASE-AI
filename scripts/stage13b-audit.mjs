/** Read-only pattern audit. Reports locations, never matching credentials. */
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const dest = 'docs/evidence/STAGE-13B';
fs.mkdirSync(dest, {recursive:true});
const git = (...args) => {
  const r = cp.spawnSync('git', ['-c','core.excludesFile=',...args], {encoding:'utf8', maxBuffer:128*1024*1024});
  if(r.status !== 0) throw Error('Git audit failed');
  return r.stdout;
};
const patterns = [
  ['provider-key', /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['google-key', /\bAIza[A-Za-z0-9_-]{35}/],
  ['groq-key', /\bgsk_[A-Za-z0-9]{40,}/],
  ['aws-key', /\bAKIA[A-Z0-9]{16}/],
];
const findings = [];
// Exact reviewed Git blobs: fake XOR crypto + in-memory API-key-storage unit fixtures.
// Only CRLF/LF differences in working files are normalized; other changes require review.
// Never print matching credential text.
const reviewedFixtures = new Set([
  'd2f2b8b5ceb4a9531787eaba6fbeb0f6135ed812',
  'bc758dc39f90fec7a73c81124d106c5445c74888',
  'f0c08c21fd14e7125ec840b46df958edb75c1f4d',
]);
const scan = (bytes, location) => {
  if(bytes.length>16*1024*1024) {
    for(let start=0;start<bytes.length;start+=1024*1024) scan(bytes.subarray(start,Math.min(bytes.length,start+1024*1024+1024)),location);
    return;
  }
  const utf8=bytes.toString('utf8'), utf16=bytes.toString('utf16le');
  for(const [kind,re] of patterns) {
    if(re.test(utf8) || re.test(utf16)) {
      const fixtureBytes=location.startsWith('working:') ? Buffer.from(utf8.replaceAll('\r\n','\n')) : bytes;
      const oid=crypto.createHash('sha1').update(`blob ${fixtureBytes.length}\0`).update(fixtureBytes).digest('hex');
      const fixture=kind==='provider-key' && location.endsWith(':tests/unit/ai-service.test.ts') && reviewedFixtures.has(oid);
      if(!findings.some(f=>f.location===location&&f.kind===kind)) findings.push({location,kind,classification:fixture?'reviewed synthetic unit fixture':'requires review'});
    }
  }
};
let historyBlobs=0;
for(const line of git('rev-list','--objects','--all').trim().split('\n')) {
  const space=line.indexOf(' '), oid=space<0?line:line.slice(0,space), name=space<0?'':line.slice(space+1);
  if(git('cat-file','-t',oid).trim() !== 'blob') continue;
  const r=cp.spawnSync('git',['cat-file','blob',oid],{maxBuffer:128*1024*1024});
  if(r.status!==0) throw Error('Cannot read historical blob');
  scan(r.stdout, `history:${oid}:${name}`); historyBlobs++;
}
const candidates=[...new Set(git('ls-files','-z','--cached','--others','--exclude-standard').split('\0').filter(Boolean))];
for(const name of candidates) if(fs.statSync(name).isFile()) scan(fs.readFileSync(name),`working:${name}`);
const archive='release/win-unpacked/resources/app.asar';
const entries=asar.listPackage(archive).map(n=>n.replaceAll('\\','/').replace(/^\//,''));
let archiveFiles=0;
const forbidden=/(^|\/)(secrets\.json|settings\.json|window-state\.json|\.env(?:\..*)?|.*\.(?:db(?:[-.].*)?|sqlite(?:[-.].*)?|pem|pfx|p12|key))$/i;
const forbiddenEntries=entries.filter(n=>forbidden.test(n));
for(const name of entries) {
  const nativeName=name.replaceAll('/',path.sep);
  const stat=asar.statFile(archive,nativeName);
  if(stat.files || stat.link) continue;
  scan(asar.extractFile(archive,nativeName),`asar:${name}`); archiveFiles++;
}
let resourceFiles=0;
function walk(dir) { for(const e of fs.readdirSync(dir,{withFileTypes:true})) {
  const p=path.join(dir,e.name);
  if(e.isDirectory()) walk(p); else if(!p.endsWith('app.asar')) {
    const name=path.relative('release/win-unpacked/resources',p).replaceAll('\\','/');
    if(forbidden.test(name)) forbiddenEntries.push(name);
    scan(fs.readFileSync(p),`resource:${name}`);resourceFiles++;
  }
}}
walk('release/win-unpacked/resources');
let runtimeFiles=0;
function runtimeWalk(dir) { for(const e of fs.readdirSync(dir,{withFileTypes:true})) {
  const p=path.join(dir,e.name);
  if(p===path.join('release/win-unpacked','resources')) continue;
  if(e.isDirectory()) runtimeWalk(p); else {
    const name=path.relative('release/win-unpacked',p).replaceAll('\\','/');
    if(forbidden.test(name)) forbiddenEntries.push(name);
    scan(fs.readFileSync(p),`runtime:${name}`);runtimeFiles++;
  }
}}
runtimeWalk('release/win-unpacked');
const installer='release/TypeEase-AI-Setup-1.0.0.exe';
const bytes=fs.readFileSync(installer);
const report={historyBlobs,candidateFiles:candidates.length,archiveFiles,resourceFiles,runtimeFiles,forbiddenEntries,findings,
  installer:{name:path.basename(installer),bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')},
  limitation:'Recognizable key patterns and data-file names only; cannot prove absence of arbitrary credentials. Owner data was not read.'};
fs.writeFileSync(`${dest}/credential-audit.json`,JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
process.exitCode=findings.some(f=>f.classification!=='reviewed synthetic unit fixture')||forbiddenEntries.length?1:0;
