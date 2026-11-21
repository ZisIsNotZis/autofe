import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createStore} from './store.mjs';
const exited=spawnSync(process.execPath,['-e',''],{windowsHide:true});assert.equal(exited.status,0);const deadId=exited.pid;
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-recovery-test-'));try{return await fn(dir);}finally{if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('autofe-recovery-test-'))throw Error('Unsafe cleanup');await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});}}
test('an abruptly terminated owner can be recovered without touching saved state',()=>temporary(async dir=>{
  const initial=await createStore(dir),file=initial.file;await initial.close();const before=await fs.readFile(file,'utf8');await fs.writeFile(path.join(dir,'store.lock'),String(deadId));
  const reopened=await createStore(dir);try{assert.equal(await fs.readFile(file,'utf8'),before);}finally{await reopened.close();}
}));
test('competing stale-owner recovery yields exactly one owner',()=>temporary(async dir=>{
  await fs.writeFile(path.join(dir,'store.lock'),String(deadId));const results=await Promise.allSettled(Array.from({length:8},()=>createStore(dir)));const owners=results.filter(r=>r.status==='fulfilled');
  try{assert.equal(owners.length,1);assert.equal(await fs.readFile(path.join(dir,'store.lock'),'utf8'),String(process.pid));}finally{for(const owner of owners)await owner.value.close();}
}));
test('live, unidentifiable and actively recovering owners are never removed',()=>temporary(async dir=>{
  const lock=path.join(dir,'store.lock');for(const text of [String(process.pid),'corrupt owner','']){await fs.writeFile(lock,text);await assert.rejects(createStore(dir),/already locked/);assert.equal(await fs.readFile(lock,'utf8'),text);}
  await fs.writeFile(lock,String(deadId));await fs.writeFile(lock+'.recovery',String(process.pid));await assert.rejects(createStore(dir),/already locked/);assert.equal(await fs.readFile(lock,'utf8'),String(deadId));
}));
