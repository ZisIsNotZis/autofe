import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {listenBrowserHTTP} from './http-listener.mjs';
import {stopOwnedBrowserProcess,removeOwnedBrowserProfile,launchBrowser} from './test-browser.mjs';

// 两个 SKIP 条件都是「测不了」，必须带原因进 TAP，而不是让读者从 pass 数里猜：
//   AUTOFE_SKIP_BROWSER=1 —— 调用方明确要求不起浏览器；
//   本机没有那个二进制 —— 文件不存在，`launchBrowser()` 只会抛 'missing browser is not a pass'。
const browserBinary=process.env.AUTOFE_CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browserSkip=process.env.AUTOFE_SKIP_BROWSER==='1'
  ?'AUTOFE_SKIP_BROWSER=1: no headless browser was launched, so this migration check did not run; this is not a pass'
  :(!existsSync(browserBinary)
    ?`SKIP: no browser binary at ${browserBinary} and AUTOFE_CHROME_PATH is unset, so this migration check did not run; this is not a pass`
    :false);

test('passive CDP observation captures real request data without replacing page functions',{skip:browserSkip},async()=>{
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><script type="module">globalThis.loaded=await fetch("/query",{method:"POST",body:JSON.stringify({term:"example"})}).then(r=>r.json())</script>');return;}
    if(req.url!=='/query'||req.method!=='POST'){res.writeHead(404);res.end();return;}
    let raw='';for await(const bytes of req)raw+=bytes;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({term:JSON.parse(raw).term,items:2}));
  });
  let browser;await listenBrowserHTTP(server,{port:0});const origin='http://127.0.0.1:'+server.address().port;
  try{
    browser=await launchBrowser();const requests=[];const unsubscribe=browser.onEvent('Network.requestWillBeSent',event=>{if(event.request.url===origin+'/query')requests.push(event.request);});await browser.send('Network.enable',{maxPostDataSize:65536});await browser.send('Page.navigate',{url:origin});await browser.wait('globalThis.loaded?.items===2');
    assert.equal(requests.length,1);assert.deepEqual(JSON.parse(requests[0].postData),{term:'example'});assert.equal(await browser.evaluate('fetch.toString().includes("[native code]")'),true);
    unsubscribe();await browser.evaluate('fetch("/query",{method:"POST",body:JSON.stringify({term:"other"})}).then(r=>r.json())');assert.equal(requests.length,1);
    const stop=browser.onEvent('Runtime.consoleAPICalled',()=>{throw Error('deliberate observer failure');});await browser.evaluate('console.log("observer test")');assert.equal(await browser.evaluate('6*7'),42);assert.equal(browser.observerErrors.length,1);stop();assert.equal(browser.exceptions.length,0);
  }finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('Windows fallback stops only the owned launcher and its child tree before profile cleanup',{skip:process.platform!=='win32'},async()=>{
  const source="const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});console.log(c.pid);setInterval(()=>{},1000)";
  const child=spawn(process.execPath,['-e',source],{stdio:['ignore','pipe','ignore'],windowsHide:true}),exited=once(child,'exit');let descendant;
  try{
    const [bytes]=await once(child.stdout,'data');descendant=Number(bytes.toString().trim());assert.ok(Number.isSafeInteger(descendant)&&descendant>0);
    await stopOwnedBrowserProcess(child);await exited;await sleep(100);
    assert.throws(()=>process.kill(descendant,0),e=>e.code==='ESRCH');
  }finally{await stopOwnedBrowserProcess(child);if(descendant)try{process.kill(descendant);}catch{}}
});

test('Windows profile cleanup waits for a real exclusive file lock and rejects unrelated paths',{skip:process.platform!=='win32'},async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-browser-')),file=path.join(directory,'lockfile');await fs.writeFile(file,'owned');
  const script="$stream=[System.IO.File]::Open($env:AUTOFE_TEST_LOCKFILE,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::None);[Console]::WriteLine('locked');[Console]::Out.Flush();[Console]::ReadLine() | Out-Null;$stream.Dispose()";
  const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,AUTOFE_TEST_LOCKFILE:file},stdio:['pipe','pipe','pipe'],windowsHide:true});let release;
  try{
    const [bytes]=await once(child.stdout,'data');assert.ok(bytes.toString().includes('locked'));
    await assert.rejects(fs.rm(directory,{recursive:true,force:true}),e=>['EBUSY','EPERM'].includes(e.code));
    release=setTimeout(()=>child.stdin.end('release\n'),500);await removeOwnedBrowserProfile(directory);assert.equal(await fs.stat(directory).catch(()=>null),null);
    await assert.rejects(removeOwnedBrowserProfile(path.join(os.tmpdir(),'unrelated-profile')),/Unsafe/);
  }finally{clearTimeout(release);await stopOwnedBrowserProcess(child);await removeOwnedBrowserProfile(directory);}
});
