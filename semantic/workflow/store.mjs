import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {equipmentDomain} from './domain.mjs';
import {Rejection} from './protocol.mjs';
import {canonical} from '../core.mjs';

export async function atomicWrite(file,state){
  const temporary=file+'.'+crypto.randomUUID()+'.tmp';
  let handle;
  try{
    handle=await fs.open(temporary,'wx');await handle.writeFile(JSON.stringify(state,null,2)+'\n');await handle.sync();await handle.close();handle=null;await fs.rename(temporary,file);
  }finally{await handle?.close();await fs.unlink(temporary).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
function deadOwner(text){
  if(!/^[1-9]\d*$/.test(text))return false;
  const owner=Number(text);if(!Number.isSafeInteger(owner)||owner>2147483647)return false;
  try{process.kill(owner,0);return false;}catch(error){return error.code==='ESRCH';}
}
async function acquireLock(file){
  const busy=()=>Error('This data directory is already locked. Stop its owner before opening another server.');
  try{return await fs.open(file,'wx');}catch(error){if(error.code!=='EEXIST')throw error;}
  const previous=await fs.readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(previous===null)return fs.open(file,'wx');
  if(!deadOwner(previous))throw busy();
  // Serialize stale-owner recovery. A second recovering process cannot unlink
  // the first process's newly acquired lock; normal acquisition never unlinks.
  const recoveryFile=file+'.recovery';let recovery;
  try{recovery=await fs.open(recoveryFile,'wx');await recovery.writeFile(String(process.pid));}
  catch(error){if(error.code==='EEXIST')throw busy();throw error;}
  try{
    const current=await fs.readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(current!==null){if(current!==previous||!deadOwner(current))throw busy();await fs.unlink(file);}
    return await fs.open(file,'wx');
  }finally{await recovery.close();await fs.unlink(recoveryFile);}
}
export async function createStore(directory,{clock=()=>new Date().toISOString(),seed=true,write=atomicWrite,domain=equipmentDomain}={}){
  directory=path.resolve(directory);await fs.mkdir(directory,{recursive:true});
  const file=path.join(directory,'state.json'),lockFile=path.join(directory,'store.lock');
  let lock;
  try{lock=await acquireLock(lockFile);await lock.writeFile(String(process.pid));}
  catch(e){if(e.code==='EEXIST')throw Error('This data directory is already locked. Stop its owner before opening another server.');throw e;}
  let state;
  try{
    try{state=JSON.parse(await fs.readFile(file,'utf8'));domain.assertState(state);}
    catch(e){if(e.code!=='ENOENT')throw e;state=domain.initialState(clock(),seed);domain.assertState(state);await write(file,state);}
  }catch(e){await lock.close();await fs.unlink(lockFile);throw e;}
  let queue=Promise.resolve(),closed=false;
  const serialize=fn=>{const next=queue.then(()=>{if(closed)throw Error('Store closed');return fn();});queue=next.catch(()=>{});return next;};
  return {
    file,
    read:()=>serialize(()=>structuredClone(state)),
    apply:(actor,request)=>serialize(async()=>{
      // An adapter never receives the authoritative in-memory object. A thrown or
      // malformed transition must not publish mutations before persistence.
      const result=await domain.execute(structuredClone(state),actor,request,clock());
      try{
        if(!result||typeof result.changed!=='boolean'||!result.receipt)throw Error();
        domain.assertState(result.state);
        const saved=result.state.receipts.find(r=>r.actorId===actor&&r.key===request.idempotencyKey);
        if(!saved||saved.receipt.id!==result.receipt.id||saved.intent!==canonical({commandId:request.commandId,inputs:request.inputs}))throw Error();
        if(canonical({...saved.receipt,replayed:false})!==canonical({...result.receipt,replayed:false}))throw Error();
        if(result.changed?(result.state.revision!==state.revision+1||result.receipt.replayed!==false):(canonical(result.state)!==canonical(state)||result.receipt.replayed!==true))throw Error();
      }catch{throw new Rejection('INVALID_DOMAIN_RESULT','领域执行结果未满足提交契约，本次操作未提交。',500);}
      if(result.changed){
        try{await write(file,result.state);}catch{throw new Rejection('PERSISTENCE_FAILED','未能保存本次操作，尚未提交；可用相同幂等键重试。',503);}
        state=result.state;
      }
      return {changed:result.changed,receipt:structuredClone(result.receipt),state:structuredClone(state)};
    }),
    close:async()=>{await queue;closed=true;await lock.close();await fs.unlink(lockFile);},
  };
}
