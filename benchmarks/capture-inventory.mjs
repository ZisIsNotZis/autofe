// Bounded public-browser source audit; does not inspect registered holdouts.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),inventory=JSON.parse(await fs.readFile(path.join(root,'inventory.json'),'utf8')),at=new Date().toISOString(),directory=path.join(root,'captures','browser-audit-'+at.replace(/[:.]/g,'-'));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),report={at,websitePassed:false,scope:'Two-device public source observations only; no business completeness, generated website pass or holdout claim.',captureScriptSHA256:hash(await fs.readFile(path.join(root,'capture-public-page.mjs'))),entries:[]};await fs.mkdir(directory,{recursive:true});
async function latest(entry,validOnly=false){
  const base=path.join(root,'captures',entry.id.replaceAll('/','-'));let names;try{names=await fs.readdir(base);}catch{return null;}
  for(const name of names.filter(n=>n.startsWith('browser-')).sort().reverse()){
    try{const file=path.join(base,name,'capture.json'),bytes=await fs.readFile(file),capture=JSON.parse(bytes);if(capture.id!==entry.id||capture.url!==entry.url)continue;if(validOnly){if(!capture.ok||capture.views?.length!==2)continue;for(const view of capture.views){if(hash(await fs.readFile(path.join(base,name,view.artifact)))!==view.sha256||hash(await fs.readFile(path.join(base,name,view.document.artifact)))!==view.document.sha256)throw Error('Changed source evidence');}}
      return {file:path.relative(root,file).replaceAll('\\','/'),sha256:hash(bytes),capture};
    }catch(error){if(error.message==='Changed source evidence')throw error;}
  }return null;
}
async function observe(entry){
  const prior=await latest(entry,true);if(prior)return {id:entry.id,status:'prior-source-reused',capture:prior.file,sha256:prior.sha256};
  const log=entry.id.replaceAll('/','-')+'.log',child=spawn(process.execPath,[path.join(root,'capture-public-page.mjs'),entry.id],{cwd:path.resolve(root,'..'),windowsHide:true,stdio:['ignore','pipe','pipe']});let output='',timedOut=false;child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  const timer=setTimeout(()=>{timedOut=true;if(process.platform==='win32'){const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});killer.on('error',()=>child.kill());}else child.kill('SIGTERM');},180000);
  const code=await new Promise(resolve=>{child.once('error',error=>{output+=error.stack;resolve(null);});child.once('close',resolve);});clearTimeout(timer);await fs.writeFile(path.join(directory,log),output);
  const result=await latest(entry);return {id:entry.id,status:code===0&&result?.capture.ok?'browser-source-captured':'browser-observation-failed',code,timedOut,log,logSHA256:hash(output),...(result?{capture:result.file,sha256:result.sha256,error:result.capture.error??null}:{}),websitePassed:false};
}
let queue=Promise.resolve();const persist=()=>queue=queue.then(async()=>{const pending=path.join(directory,'index.pending.json');await fs.writeFile(pending,JSON.stringify(report,null,2)+'\n');await fs.rename(pending,path.join(directory,'index.json'));});
let next=0;async function worker(){while(next<inventory.entries.length){const entry=inventory.entries[next++],result=await observe(entry);report.entries.push(result);await persist();console.log(JSON.stringify({done:report.entries.length,total:inventory.entries.length,id:entry.id,status:result.status}));}}
await Promise.all([worker(),worker()]);report.finishedAt=new Date().toISOString();report.counts=Object.fromEntries([...new Set(report.entries.map(e=>e.status))].map(status=>[status,report.entries.filter(e=>e.status===status).length]));await persist();console.log(JSON.stringify({ok:true,directory,counts:report.counts,websitePassed:false}));
