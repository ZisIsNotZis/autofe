import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {canonical,compile} from '../core.mjs';
import {validate as validateReadV02} from '../compat/v02/core.mjs';
import {validateModel,validateInputs} from './contract.mjs';
import {initialState,modelFor,execute,assertState,day,addDays} from './domain.mjs';
import {atomicWrite,createStore} from './store.mjs';
import {createApp} from './server.mjs';
import {renderCommand} from './command-renderer.mjs';
const now='2026-11-12T07:00:00.000Z',root=path.dirname(fileURLToPath(import.meta.url));
const request=(id,inputs,revision,key=crypto.randomUUID())=>({commandId:id,inputs,expectedRevision:revision,idempotencyKey:key});
const borrow=(revision=0,key)=>request('request-loan',{asset:'camera',purpose:'社区活动拍摄',due:'2026-11-19'},revision,key);
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-workflow-test-'));try{return await fn(dir);}finally{const resolved=path.resolve(dir),parent=path.resolve(os.tmpdir());if(path.dirname(resolved)!==parent||!path.basename(resolved).startsWith('autofe-workflow-test-'))throw Error('Refused unsafe cleanup');await fs.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}}

test('historical v0.2 archive remains byte-identical',async()=>{
  const freeze=JSON.parse(await fs.readFile(path.join(root,'../evidence/v02-freeze.json'),'utf8'));
  for(const [file,hash]of Object.entries(freeze.files))assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(root,'../compat/v02',file))).digest('hex'),hash,file);
});
test('unseen stateful task fails the actual archived v0.2 instead of being hidden in purpose text',async()=>{
  const baseline=JSON.parse(await fs.readFile(path.join(root,'../compat/v02/models/ni-rates.json'),'utf8'));assert.equal(validateReadV02(baseline).ok,true);
  baseline.commands=modelFor(initialState(now),'lin',now).commands;
  const result=validateReadV02(baseline);assert.equal(result.ok,false);assert.ok(result.errors.some(e=>e.path==='$.commands'));
});
test('all three trusted session identities produce valid command/read models',()=>{
  const s=initialState(now);for(const actor of s.actors){const model=modelFor(s,actor.id,now);assert.equal(validateModel(model).ok,true);assert.equal(model.actor.id,actor.id);}
});
for(const [name,mutate]of [
  ['root layout',m=>m.layout='modal'],['command component',m=>m.commands[0].component='form'],['input widget',m=>m.commands[0].input[0].widget='select'],
  ['unresolved candidates',m=>m.commands[0].input[0].candidates.push('invented')],['duplicate input',m=>m.commands[0].input.push(m.commands[0].input[0])],
  ['invalid date constraint',m=>m.commands[0].input[2].notAfter='2026-02-31'],['unknown input type',m=>m.commands[0].input[1].type='textarea'],
  ['invalid revision',m=>m.revision=-1],['duplicate command',m=>m.commands.push(m.commands[0])],['missing availability explanation',m=>m.commands[0].availability.reason=''],
])test('contract rejects '+name,()=>{const m=modelFor(initialState(now),'lin',now);mutate(m);assert.equal(validateModel(m).ok,false);});
test('generic command renderer accepts new domain operation words without frontend branches',()=>{
  const m=modelFor(initialState(now),'lin',now);m.commands[0].id='record-inspection';m.commands[0].purpose='记录检测结果';m.commands[0].outcome={code:'inspection-recorded',description:'保留检测记录'};
  assert.equal(validateModel(m).ok,true);const html=renderCommand(m,'record-inspection');assert.ok(html.includes('记录检测结果'));assert.ok(html.includes('name="asset"'));assert.ok(!html.includes('request-loan'));
});
test('server business date follows Asia/Shanghai including UTC day boundary',()=>{
  assert.equal(day('2026-11-12T17:00:00Z'),'2026-11-13');assert.equal(addDays('2026-12-25',14),'2027-01-08');
});
test('complete request → approve → return cycle changes persisted business facts',()=>{
  let s=initialState(now,false);const original=canonical(s),created=execute(s,'lin',borrow(),now);assert.equal(canonical(s),original);s=created.state;
  const id=created.receipt.record;assert.equal(s.loans[0].status,'pending');assert.equal(modelFor(s,'lin',now).knowledge.collections[0].records.find(r=>r.id==='camera').values.status,'可借用');
  s=execute(s,'zhou',request('approve-loan',{loan:id},1),now).state;assert.equal(s.loans[0].status,'on-loan');
  s=execute(s,'lin',request('return-loan',{loan:id},2),now).state;assert.equal(s.loans[0].status,'returned');assert.equal(s.events.length,3);assert.equal(s.receipts.length,3);assertState(s);
  assert.deepEqual(compile(modelFor(s,'lin',now).knowledge,'inspect-history').records.map(r=>r.values.sequence),[3,2,1],'equal timestamps must preserve authoritative commit order');
});
test('request can be cancelled only while pending; rejected decisions retain their reason',()=>{
  let a=execute(initialState(now,false),'lin',borrow(),now);let s=execute(a.state,'lin',request('cancel-loan',{loan:a.receipt.record},1),now).state;assert.equal(s.loans[0].status,'cancelled');
  assert.throws(()=>execute(s,'zhou',request('approve-loan',{loan:a.receipt.record},2),now));
  a=execute(initialState(now,false),'lin',borrow(),now);s=execute(a.state,'zhou',request('reject-loan',{loan:a.receipt.record,reason:'设备需安排检修'},1),now).state;assert.equal(s.loans[0].status,'rejected');assert.equal(s.loans[0].decision,'设备需安排检修');
});
test('same-timestamp ordering negative control exposes a wrong chronological proxy',()=>{
  let a=execute(initialState(now,false),'lin',borrow(),now),s=execute(a.state,'zhou',request('approve-loan',{loan:a.receipt.record},1),now).state;
  s=execute(s,'lin',request('return-loan',{loan:a.receipt.record},2),now).state;s.events.forEach((e,i)=>e.id='event-0'+(i+1));
  const good=modelFor(s,'lin',now).knowledge,bad=structuredClone(good);bad.collections.find(c=>c.id==='history').order.by='occurred';
  assert.deepEqual(compile(good,'inspect-history').records.map(r=>r.values.sequence),[3,2,1]);
  assert.notDeepEqual(compile(bad,'inspect-history').records.map(r=>r.values.sequence),[3,2,1]);
});
test('same idempotency key returns original receipt; changed intent is rejected',()=>{
  const r=borrow(0,'replay-key-12345'),first=execute(initialState(now,false),'lin',r,now),again=execute(first.state,'lin',r,now);
  assert.equal(again.changed,false);assert.equal(again.receipt.id,first.receipt.id);assert.equal(again.receipt.replayed,true);assert.equal(again.state.revision,1);
  assert.throws(()=>execute(first.state,'lin',{...r,inputs:{...r.inputs,purpose:'不同的用途'}},now),e=>e.code==='KEY_REUSED');
});
for(const [name,actor,modify,code]of [
  ['role forgery','lin',r=>({...r,role:'custodian'}),'BAD_REQUEST'],['actor forgery','lin',r=>({...r,actor:'zhou'}),'BAD_REQUEST'],
  ['late due date','lin',r=>({...r,inputs:{...r.inputs,due:'2026-12-30'}}),'INVALID_INPUT'],['past due date','lin',r=>({...r,inputs:{...r.inputs,due:'2026-11-11'}}),'INVALID_INPUT'],
  ['blank purpose','lin',r=>({...r,inputs:{...r.inputs,purpose:'  '}}),'INVALID_INPUT'],['unknown input','lin',r=>({...r,inputs:{...r.inputs,stock:100}}),'INVALID_INPUT'],
  ['numeric purpose','lin',r=>({...r,inputs:{...r.inputs,purpose:2}}),'INVALID_INPUT'],['missing key','lin',r=>({...r,idempotencyKey:''}),'BAD_KEY'],
  ['admin self-service request','zhou',r=>r,'FORBIDDEN'],['unknown operation','lin',r=>({...r,commandId:'magic'}),'UNKNOWN_COMMAND'],
])test('rejects '+name+' without mutating state',()=>{
  const s=initialState(now,false),before=canonical(s);assert.throws(()=>execute(s,actor,modify(borrow()),now),e=>e.code===code);assert.equal(canonical(s),before);
});
test('stale version and forbidden approval cannot mutate state',()=>{
  const a=execute(initialState(now,false),'lin',borrow(),now),s=a.state,before=canonical(s);
  assert.throws(()=>execute(s,'zhou',request('approve-loan',{loan:a.receipt.record},0),now),e=>e.code==='STALE_MODEL');
  assert.throws(()=>execute(s,'lin',request('approve-loan',{loan:a.receipt.record},1),now),e=>e.code==='FORBIDDEN');assert.equal(canonical(s),before);
});
test('other borrowers cannot read purposes or act on hidden requests',()=>{
  const a=execute(initialState(now,false),'lin',borrow(),now),m=modelFor(a.state,'chen',now);assert.equal(m.knowledge.collections.find(c=>c.id==='loans').records.length,0);
  assert.ok(!canonical(m).includes('社区活动拍摄'));assert.throws(()=>execute(a.state,'chen',request('cancel-loan',{loan:a.receipt.record},1),now));
});
test('approval rechecks time after previously valid request expires',()=>{
  const a=execute(initialState(now,false),'lin',borrow(),now);assert.throws(()=>execute(a.state,'zhou',request('approve-loan',{loan:a.receipt.record},1),'2026-11-20T07:00:00Z'));assert.equal(a.state.loans[0].status,'pending');
});
test('candidate input uses stable business identity, not option label',()=>{
  const m=modelFor(initialState(now,false),'lin',now);assert.equal(validateInputs(m,'request-loan',{asset:'便携相机',purpose:'拍摄活动',due:'2026-11-19'}).ok,false);
});
test('concurrent approvals serialize and cannot allocate a device twice',()=>temporary(async dir=>{
  const store=await createStore(dir,{clock:()=>now,seed:false});
  try{
    const a=await store.apply('lin',borrow(0)),b=await store.apply('chen',borrow(1));
    const outcomes=await Promise.allSettled([store.apply('zhou',request('approve-loan',{loan:a.receipt.record},2)),store.apply('zhou',request('approve-loan',{loan:b.receipt.record},2))]);
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(outcomes.find(r=>r.status==='rejected').reason.code,'STALE_MODEL');
    const s=await store.read();assert.equal(s.loans.filter(l=>l.status==='on-loan').length,1);assert.equal(s.loans.filter(l=>l.status==='pending').length,1);assert.equal(s.revision,3);assertState(s);
  }finally{await store.close();}
}));
test('data and idempotent receipts survive store restart',()=>temporary(async dir=>{
  let store=await createStore(dir,{clock:()=>now,seed:false});const r=borrow(),a=await store.apply('lin',r);await store.close();
  store=await createStore(dir,{clock:()=>now,seed:false});try{const b=await store.apply('lin',r);assert.equal(b.receipt.id,a.receipt.id);assert.equal(b.receipt.replayed,true);assert.equal((await store.read()).loans.length,1);}finally{await store.close();}
}));
test('persistence failure does not acknowledge or publish a state change',()=>temporary(async dir=>{
  let fail=false;const store=await createStore(dir,{clock:()=>now,seed:false,write:async(f,s)=>{if(fail)throw Error('simulated disk failure');await atomicWrite(f,s);}});
  try{const before=await fs.readFile(store.file,'utf8');fail=true;await assert.rejects(store.apply('lin',borrow()),e=>e.code==='PERSISTENCE_FAILED');assert.equal((await store.read()).revision,0);assert.equal(await fs.readFile(store.file,'utf8'),before);}finally{await store.close();}
}));
test('second owner is refused; corrupt state is not silently reinitialized',()=>temporary(async dir=>{
  const store=await createStore(dir,{clock:()=>now});await assert.rejects(createStore(dir,{clock:()=>now}),/locked/);await store.close();
  await fs.writeFile(path.join(dir,'state.json'),'{broken');await assert.rejects(createStore(dir,{clock:()=>now}));assert.equal(await fs.readFile(path.join(dir,'state.json'),'utf8'),'{broken');
}));
test('corrupt persisted receipt and event ownership are rejected',()=>{
  const a=execute(initialState(now,false),'lin',borrow(),now),bad=structuredClone(a.state);bad.receipts[0].receipt.record='another-loan';assert.throws(()=>assertState(bad),/mismatch/);
  const badEvent=structuredClone(a.state);badEvent.events[0].actorId='invented';assert.throws(()=>assertState(badEvent),/identity/);
});

function client(origin){let cookie='',csrf='';return {
  get:async(path='/api/model')=>{const r=await fetch(origin+path,{headers:{Cookie:cookie}});const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const body=await r.json();if(body.session)csrf=body.session.csrf;return {status:r.status,...body};},
  post:async(path,body,headers={})=>{const r=await fetch(origin+path,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrf,...headers},body:JSON.stringify(body)});const data=await r.json();if(data.session)csrf=data.session.csrf;return {status:r.status,...data};},
};}
test('HTTP session authority, rules, provenance and durable new model form a real loop',()=>temporary(async directory=>{
  const app=await createApp({directory,clock:()=>now,seed:false});try{
    const lin=client(app.origin),zhou=client(app.origin);await lin.get();await zhou.get();await zhou.post('/api/demo/session',{actor:'zhou'});
    const a=await lin.post('/api/commands',borrow());assert.equal(a.status,200);assert.equal(a.model.revision,1);assert.ok(a.receipt.id);
    const unauthorized=await lin.post('/api/commands',request('approve-loan',{loan:a.receipt.record},1));assert.equal(unauthorized.status,403);assert.equal(unauthorized.model.revision,1);
    const b=await zhou.post('/api/commands',request('approve-loan',{loan:a.receipt.record},1));assert.equal(b.status,200);assert.equal(b.model.knowledge.collections.find(c=>c.id==='loans').records[0].values.status,'借用中');
    const c=await lin.post('/api/commands',request('return-loan',{loan:a.receipt.record},2));assert.equal(c.status,200);assert.equal(c.model.revision,3);
    const read=await lin.get();assert.equal(read.model.knowledge.collections.find(c=>c.id==='assets').records.find(r=>r.id==='camera').values.status,'可借用');
    const source=read.model.knowledge.sources.find(s=>s.id==='runtime-state'),snapshot=await lin.get('/api/snapshot');
    const {status,...body}=snapshot;assert.equal(crypto.createHash('sha256').update(canonical(body)).digest('hex'),source.sha256);
    assert.equal(JSON.parse(await fs.readFile(app.store.file,'utf8')).events.length,3);
  }finally{await app.close();}
}));
test('HTTP rejects cross-origin/missing CSRF and keeps failures out of event log',()=>temporary(async directory=>{
  const app=await createApp({directory,clock:()=>now,seed:false});try{
    const c=client(app.origin);await c.get();assert.equal((await c.post('/api/commands',borrow(),{Origin:'https://example.invalid'})).status,403);assert.equal((await c.post('/api/commands',borrow(),{'X-CSRF-Token':''})).status,403);
    assert.equal((await c.post('/api/commands',{...borrow(),actor:'zhou'})).status,400);assert.equal((await app.store.read()).revision,0);
    const r=await fetch(app.origin+'/.data/state.json');assert.notEqual(r.status,200);
  }finally{await app.close();}
}));
