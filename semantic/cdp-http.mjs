// CDP discovery is local HTTP administration, not a browser navigation. Node's
// fetch applies browser forbidden-port rules to Chrome's random debug port.
import http from 'node:http';
import fs from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
// Launcher exits are not browser exits: a Chromium compat-layer relaunch hands the browser to a
// different process, so `child` can exit 0 while the real browser is still starting up.
export async function waitForDebugPort(file,child,{timeout=45000,interval=100,exitGrace=2000,read=path=>fs.readFile(path,'utf8')}={}){
  const deadline=Date.now()+timeout;let lastError,exitedAt;
  while(Date.now()<deadline){
    try{
      const [port,endpoint]=String(await read(file)).trim().split(/\r?\n/);
      if(/^\d+$/.test(port)&&+port>0&&+port<=65535&&/^\/devtools\/browser\/\S+$/.test(endpoint??''))return port;
    }catch(error){if(!['ENOENT','EBUSY','EPERM'].includes(error.code))throw error;lastError=error;}
    // The owned launcher is gone. Treat that as terminal only after a short grace period in which
    // no readiness file appeared; readiness is the deciding fact, not the launcher's exit status.
    if(child&&(child.exitCode!=null||child.signalCode!=null)){
      exitedAt??=Date.now();
      if(Date.now()-exitedAt>=exitGrace)throw Error('Owned browser exited before debug readiness (exit='+(child.exitCode??child.signalCode)+'; no readiness file within '+exitGrace+'ms of launcher exit'+(lastError?'; last read error '+lastError.code:'')+')');
    }
    await sleep(interval);
  }
  throw Error('Owned browser debug file did not become readable and complete'+(lastError?' ('+lastError.code+')':'')+'; pid='+child?.pid+'; startup timeout='+timeout+'ms');
}
function localAdminGet(port,pathName,{timeout=10000,limit=1048576}={}){
  if(!/^\d+$/.test(String(port))||+port<1||+port>65535)return Promise.reject(Error('Invalid debug port'));
  return new Promise((resolve,reject)=>{
    const request=http.get({hostname:'127.0.0.1',port:Number(port),path:pathName,timeout},response=>{
      if(response.statusCode!==200){response.resume();reject(Error('Debug discovery HTTP '+response.statusCode));return;}
      let data='';response.setEncoding('utf8');response.on('data',chunk=>{data+=chunk;if(Buffer.byteLength(data)>limit)request.destroy(Error('Debug response too large'));});response.on('error',reject);response.on('end',()=>{resolve(data);});
    });request.on('error',reject);request.on('timeout',()=>request.destroy(Error('Debug discovery timeout')));
  });
}
// `/json/version` is the cheapest proof that the port speaking CDP is a Chromium-family browser.
export function readBrowserVersion(port){
  return localAdminGet(port,'/json/version').then(data=>{const value=JSON.parse(data);if(!value||typeof value!=='object')throw Error('Invalid debug version response');return value;});
}
export function chromiumIdentity(version){
  const match=/^(HeadlessChrome|Chrome|Chromium|Edg|Microsoft Edge)\//.exec(String(version?.Browser??''));
  return match?match[0].slice(0,-1):null;
}
export function readDebugTargets(port){
  return localAdminGet(port,'/json/list').then(data=>JSON.parse(data));
}
