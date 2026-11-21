// Dependency-free CPU-only CDP fixture shared by migration experiments.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readBrowserVersion,chromiumIdentity,readDebugTargets,waitForDebugPort} from './cdp-http.mjs';
export async function stopOwnedBrowserProcess(child){
  if(!child||child.exitCode!=null||child.signalCode!=null)return;
  if(process.platform==='win32')await new Promise(resolve=>{
    const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
    const timer=setTimeout(()=>{killer.kill();resolve();},5000),done=()=>{clearTimeout(timer);resolve();};killer.once('error',done);killer.once('exit',done);
  });
  child.kill();
}
export async function removeOwnedBrowserProfile(profile){
  if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('autofe-browser-'))throw Error('Unsafe profile cleanup');
  // Windows can retain the profile lock briefly after Browser.close and process exit.
  // Retry deletion of this owned directory, never the browser experiment itself.
  const deadline=Date.now()+10000;
  for(;;){try{await fsp.rm(profile,{recursive:true,force:true});return;}catch(error){if(!['EBUSY','EPERM','ENOTEMPTY'].includes(error.code)||Date.now()>=deadline)throw error;await sleep(250);}}
}
export async function launchBrowser({proxy=process.env.AUTOFE_BROWSER_PROXY}={}){
  const executable=process.env.AUTOFE_CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if(!fs.existsSync(executable))throw Error('An installed Chromium is required; missing browser is not a pass.');
  if(proxy){const u=new URL(proxy);if(!['http:','https:','socks5:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid explicit browser proxy');}
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'autofe-browser-'));
  const child=spawn(executable,['--headless','--disable-gpu','--no-first-run','--disable-extensions',...(proxy?['--proxy-server='+proxy]:[]),'--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
  let socket,port;const exceptions=[],observerErrors=[],observers=new Map();let seq=0;const pending=new Map();
  const onEvent=(method,callback)=>{if(typeof method!=='string'||typeof callback!=='function')throw Error('Invalid CDP observer');const listeners=observers.get(method)??new Set();listeners.add(callback);observers.set(method,listeners);return ()=>{listeners.delete(callback);if(!listeners.size)observers.delete(method);};};
  const send=(method,params={},options={})=>new Promise((ok,no)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);no(Error('CDP timeout: '+method));},options.timeout??(method==='Page.navigate'?30000:10000));pending.set(id,{ok,no,timer});socket.send(JSON.stringify({id,method,params}));}).then(result=>{if(method==='Page.navigate'&&result.errorText)throw Error('Browser navigation failed: '+result.errorText);return result;});
  // A compat-layer relaunch hands the browser to a process that is not `child`, so
  // stopOwnedBrowserProcess(child) cannot reach it. Ask the browser on our own debug port to quit
  // before falling back to the owned launcher tree; otherwise every run leaks a live browser.
  async function closeRelaunchedBrowser(){
    if(!port)return;
    try{const version=await readBrowserVersion(port);const endpoint=version.webSocketDebuggerUrl;if(!endpoint)return;const ws=new WebSocket(endpoint);await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('browser close timeout')),5000);ws.onopen=()=>{clearTimeout(timer);ok();};ws.onerror=no;});ws.send(JSON.stringify({id:1,method:'Browser.close'}));await sleep(500);try{ws.close();}catch{}}catch{}
  }
  async function close(){
    if(socket?.readyState===WebSocket.OPEN)await send('Browser.close').catch(()=>{});
    if(child.exitCode!=null||child.signalCode!=null)await closeRelaunchedBrowser();
    socket?.close();observers.clear();await stopOwnedBrowserProcess(child);for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('Browser closed'));}pending.clear();
    await removeOwnedBrowserProfile(profile);
  }
  try{
    const active=path.join(profile,'DevToolsActivePort');port=await waitForDebugPort(active,child);
    // Readiness is the browser answering CDP on its own debug port, not the launcher's exit code.
    const identity=chromiumIdentity(await readBrowserVersion(port));if(!identity)throw Error('Debug port '+port+' is not speaking CDP as a Chromium-family browser');
    const targets=await readDebugTargets(port);
    const endpoint=targets.find(t=>t.type==='page')?.webSocketDebuggerUrl;if(!endpoint)throw Error('Owned browser has no page target');
    socket=new WebSocket(endpoint);await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=event=>no(Error('CDP WebSocket failed at '+endpoint+'; browser exit='+child.exitCode+'; '+String(event.error??event.message??event.type)));});
    socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);for(const callback of observers.get(m.method)??[])try{const result=callback(m.params);if(result?.then)result.catch(error=>observerErrors.push({method:m.method,error:String(error)}));}catch(error){observerErrors.push({method:m.method,error:String(error)});}if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.no(Error(JSON.stringify(m.error))):p.ok(m.result);}};
    const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
    const wait=async (expression,{timeout=10000}={})=>{const until=Date.now()+timeout;do{if(await evaluate(expression))return;await sleep(50);}while(Date.now()<until);const page=await evaluate('({url:location.href,title:document.title,state:document.readyState,text:document.body?.innerText.slice(0,300)})').catch(()=>null);throw Error('UI timeout: '+expression+'; page='+JSON.stringify(page));};
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const fill=(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.enable',{}, {timeout:30000});await send('Runtime.enable',{}, {timeout:30000});return {send,evaluate,wait,click,fill,exceptions,observerErrors,onEvent,close};
  }catch(error){try{await close();}catch(cleanup){throw new AggregateError([error,cleanup],'Browser operation and owned-profile cleanup both failed');}throw error;}
}
