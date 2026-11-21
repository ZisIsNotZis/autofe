import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {supportDomain,initialState,modelFor,execute,assertState} from './domain.mjs';
import {createStore} from '../../workflow/store.mjs';
import {createApp} from '../../workflow/server.mjs';
import {equipmentDomain} from '../../workflow/domain.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {planActivity} from '../../workflow/activity.mjs';
import {renderCommand} from '../../workflow/command-renderer.mjs';
import {canonical} from '../../core.mjs';
import {validateModel as validateV04,validateInputs as inputsV04} from '../../compat/v04/workflow/contract.mjs';
const now='2026-11-12T07:00:00Z',root=path.dirname(fileURLToPath(import.meta.url));
const request=(commandId,inputs,revision,key=crypto.randomUUID())=>({commandId,inputs,expectedRevision:revision,idempotencyKey:key});
const report=(revision=0,key)=>request('submit-report',{category:'category-network',title:'连接频繁中断',problem:'网络连接反复中断，无法正常完成协作任务。'},revision,key);
const run=(state,actor,id,inputs,time=now)=>execute(state,actor,request(id,inputs,state.revision),time);
function assigned(){const first=execute(initialState(now,false),'mei',report(),now),id=first.receipt.record;return {id,state:run(first.state,'qiao','assign-work',{ticket:id,engineer:'han',due:'2026-11-14'}).state};}
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-support-test-'));try{return await fn(dir);}finally{if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('autofe-support-test-'))throw Error('Unsafe cleanup');await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});}}

test('historical v0.4 archive remains byte-identical',async()=>{
  const freeze=JSON.parse(await fs.readFile(path.join(root,'evidence/frontend-freeze.json'),'utf8'));
  for(const [file,hash]of Object.entries(freeze.files))assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(root,'../../compat/v04',file))).digest('hex'),hash,file);
});
test('five entirely new actors yield valid models without changing the contract',()=>{
  const state=initialState(now);for(const a of state.actors){const m=modelFor(state,a.id,now);assert.equal(validateModel(m).ok,true);assert.equal(m.actor.id,a.id);assert.ok(!m.commands.some(c=>c.id.includes('loan')));}
});
test('intake command binds one ticket while retaining the second reference role as a choice',()=>{
  const state=initialState(now),m=modelFor(state,'qiao',now),item=planActivity(m).groups[0].items[0],action=item.actions.find(a=>a.commandId==='assign-work');
  assert.deepEqual(action.binding,{ticket:'ticket-sample'});const html=renderCommand(m,action.commandId,{},action.binding);
  assert.ok(html.includes('type="hidden" name="ticket"'));assert.ok(html.includes('select name="engineer"'));assert.ok(html.includes('共享文档无法打开'));
});
test('responsibility is carried by the assignee; reporter waits without a duplicate work obligation',()=>{
  const {state}=assigned();assert.deepEqual(planActivity(modelFor(state,'han',now)).groups.map(g=>g.id),['responsibilities']);assert.deepEqual(planActivity(modelFor(state,'mei',now)).groups.map(g=>g.id),['awaiting']);
});
test('engineer submits a solution but only reporter can close the case',()=>{
  let {state,id}=assigned();state=run(state,'han','submit-solution',{ticket:id,solution:'已重新配置网络参数并验证连接恢复。'}).state;
  assert.equal(state.tickets[0].status,'awaiting-confirmation');assert.equal(planActivity(modelFor(state,'mei',now)).groups[0].id,'to-decide');assert.equal(planActivity(modelFor(state,'han',now)).groups[0].id,'awaiting');
  assert.throws(()=>run(state,'han','confirm-solution',{ticket:id}),e=>e.code==='FORBIDDEN');
  state=run(state,'mei','confirm-solution',{ticket:id}).state;assert.equal(state.tickets[0].status,'closed');assert.equal(state.tickets[0].solutions.length,1);assert.deepEqual(planActivity(modelFor(state,'han',now)).groups,[]);assertState(state);
});
test('reopen preserves deadline and original solution while restoring the same owner',()=>{
  let {state,id}=assigned();state=run(state,'han','submit-solution',{ticket:id,solution:'已调整接入配置，请确认是否恢复。'}).state;
  state=run(state,'mei','reopen-work',{ticket:id,feedback:'问题仍然存在，下午又出现重复断开。'},'2026-11-20T07:00:00Z').state;
  const t=state.tickets[0];assert.equal(t.status,'assigned');assert.equal(t.assigneeId,'han');assert.equal(t.due,'2026-11-14');assert.equal(t.solutions.length,1);assert.equal(t.followups.length,1);
  state=run(state,'han','submit-solution',{ticket:id,solution:'已更换接入设备并持续测试无断开。'},'2026-11-20T08:00:00Z').state;assert.equal(state.tickets[0].solutions.length,2);
});
test('reassignment transfers authority without resetting the deadline or history',()=>{
  let {state,id}=assigned();state=run(state,'qiao','adjust-owner',{ticket:id,engineer:'xu'}).state;assert.equal(state.tickets[0].assigneeId,'xu');assert.equal(state.tickets[0].due,'2026-11-14');
  assert.equal(modelFor(state,'han',now).knowledge.collections.find(c=>c.id==='tickets').records.length,0);assert.equal(planActivity(modelFor(state,'xu',now)).groups[0].id,'responsibilities');
  assert.throws(()=>run(state,'han','submit-solution',{ticket:id,solution:'不再有权提交该工单的解决方案。'}));
});
test('declined request remains a decision for the reporter with an explicit reason',()=>{
  const a=execute(initialState(now,false),'mei',report(),now),state=run(a.state,'qiao','decline-report',{ticket:a.receipt.record,reason:'此问题由其他团队受理，请联系对应负责人'}).state;
  const p=planActivity(modelFor(state,'mei',now));assert.equal(p.groups[0].id,'declined');assert.ok(p.groups[0].items[0].relation.reason.includes('其他团队'));assert.equal(modelFor(state,'han',now).knowledge.collections.find(c=>c.id==='tickets').records.length,0);
});
for(const [name,actor,change,code]of [
  ['role forgery','mei',r=>({...r,role:'dispatcher'}),'BAD_REQUEST'],['actor forgery','mei',r=>({...r,actor:'qiao'}),'BAD_REQUEST'],
  ['unrelated role submitting report','han',r=>r,'FORBIDDEN'],['short problem','mei',r=>({...r,inputs:{...r.inputs,problem:'短'}}),'INVALID_INPUT'],
  ['unknown category','mei',r=>({...r,inputs:{...r.inputs,category:'other'}}),'INVALID_INPUT'],['unknown input','mei',r=>({...r,inputs:{...r.inputs,assignee:'han'}}),'INVALID_INPUT'],
  ['unknown command','mei',r=>({...r,commandId:'anything'}),'UNKNOWN_COMMAND'],
])test('rejects '+name+' without mutating the state',()=>{
  const state=initialState(now,false),before=canonical(state);assert.throws(()=>execute(state,actor,change(report()),now),e=>e.code===code);assert.equal(canonical(state),before);
});
test('another reporter cannot read the issue or confirm its solution',()=>{
  let {state,id}=assigned();state=run(state,'han','submit-solution',{ticket:id,solution:'问题已定位并修复，等待验证。'}).state;
  const model=modelFor(state,'fang',now);assert.equal(model.knowledge.collections.find(c=>c.id==='tickets').records.length,0);assert.ok(!canonical(model).includes('网络连接反复中断'));
  assert.throws(()=>run(state,'fang','confirm-solution',{ticket:id}));
});
test('same-key replay uses the shared protocol without duplicating a ticket',()=>{
  const r=report(0,'support-replay-123'),a=execute(initialState(now,false),'mei',r,now),b=execute(a.state,'mei',r,now);assert.equal(b.changed,false);assert.equal(b.receipt.id,a.receipt.id);assert.equal(b.state.tickets.length,1);
  assert.throws(()=>execute(a.state,'mei',{...r,inputs:{...r.inputs,title:'不同问题'}},now),e=>e.code==='KEY_REUSED');
});
test('concurrent assignments cannot silently overwrite ownership',()=>temporary(async dir=>{
  const store=await createStore(dir,{domain:supportDomain,clock:()=>now,seed:false});try{
    const a=await store.apply('mei',report());const outcomes=await Promise.allSettled(['han','xu'].map(engineer=>store.apply('qiao',request('assign-work',{ticket:a.receipt.record,engineer,due:'2026-11-14'},1))));
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(outcomes.find(x=>x.status==='rejected').reason.code,'STALE_MODEL');assert.equal((await store.read()).revision,2);
  }finally{await store.close();}
}));
test('support state and receipts survive restarting the shared store',()=>temporary(async dir=>{
  let store=await createStore(dir,{domain:supportDomain,clock:()=>now,seed:false});const r=report(),a=await store.apply('mei',r);await store.close();store=await createStore(dir,{domain:supportDomain,clock:()=>now,seed:false});try{assert.equal((await store.apply('mei',r)).receipt.id,a.receipt.id);assert.equal((await store.read()).tickets.length,1);}finally{await store.close();}
}));
test('a wrong domain cannot open and rewrite the other domain state',()=>temporary(async dir=>{
  const store=await createStore(dir,{domain:supportDomain,clock:()=>now});const file=store.file;await store.close();const before=await fs.readFile(file,'utf8');
  await assert.rejects(createStore(dir,{domain:equipmentDomain,clock:()=>now}));assert.equal(await fs.readFile(file,'utf8'),before);
}));
test('host refuses invalid adapter identities before creating a default directory',async()=>{
  await assert.rejects(createApp({domain:{...supportDomain,id:'../outside'}}),/Invalid domain adapter/);
});
test('mutating then throwing inside an adapter cannot corrupt authoritative state',()=>temporary(async dir=>{
  const unsafe={...supportDomain,execute:async state=>{state.revision=99;state.tickets=[];throw Error('adapter failed after mutation');}};
  const store=await createStore(dir,{domain:unsafe,clock:()=>now});try{const bytes=await fs.readFile(store.file,'utf8');await assert.rejects(store.apply('mei',report()));assert.equal((await store.read()).revision,0);assert.equal(await fs.readFile(store.file,'utf8'),bytes);}finally{await store.close();}
}));
test('valid asynchronous adapter results are accepted; callers cannot mutate stored receipts',()=>temporary(async dir=>{
  const domain={...supportDomain,execute:async(...args)=>supportDomain.execute(...args)};
  const store=await createStore(dir,{domain,clock:()=>now,seed:false});try{const a=await store.apply('mei',report()),description=a.receipt.description;a.receipt.description='changed by caller';a.state.tickets=[];const s=await store.read();assert.equal(s.receipts[0].receipt.description,description);assert.equal(s.tickets.length,1);}finally{await store.close();}
}));
test('malformed adapter receipt is refused before any state or file commit',()=>temporary(async dir=>{
  const domain={...supportDomain,execute:(...args)=>{const r=supportDomain.execute(...args);r.receipt={...r.receipt,record:'wrong-record-with-same-receipt-id'};return r;}};
  const store=await createStore(dir,{domain,clock:()=>now,seed:false});try{const before=await fs.readFile(store.file,'utf8');await assert.rejects(store.apply('mei',report()),e=>e.code==='INVALID_DOMAIN_RESULT');assert.equal((await store.read()).revision,0);assert.equal(await fs.readFile(store.file,'utf8'),before);}finally{await store.close();}
}));
test('historical counterexample remains reproducible; current model rejects same owner declaratively',async()=>{
  const old=JSON.parse(await fs.readFile(path.join(root,'../../compat/v04/support-models.json'),'utf8'));
  assert.equal(inputsV04(old.dispatcher,'adjust-owner',{ticket:old.id,engineer:'han'}).ok,true);
  const {state,id}=assigned(),m=modelFor(state,'qiao',now),inputs={ticket:id,engineer:'han'};
  assert.equal(validateInputs(m,'adjust-owner',inputs).ok,false);
  assert.throws(()=>run(state,'qiao','adjust-owner',inputs),e=>e.code==='INVALID_INPUT'&&e.fields.some(f=>f.path==='engineer'));
});
test('historical date-only rejection remains; current typed deadline preserves precision',async()=>{
  const old=JSON.parse(await fs.readFile(path.join(root,'../../compat/v04/support-models.json'),'utf8'));
  old.engineer.relationships[0].due='2026-11-12T07:30:00Z';assert.equal(validateV04(old.engineer).ok,false);
  const {state}=assigned(),m=modelFor(state,'han',now);m.relationships[0].due={instant:'2026-11-12T07:30:00Z'};assert.equal(validateModel(m).ok,true);
});
test('historical shell coupling is retained as evidence; current shell uses general language',async()=>{
  const old=await fs.readFile(path.join(root,'../../compat/v04/workflow/index.html'),'utf8');assert.ok(old.includes('设备目录与完整记录'));
  const html=await fs.readFile(path.join(root,'../../workflow/index.html'),'utf8');assert.ok(html.includes('业务资料与完整记录'));assert.ok(!html.includes('演示人物与设备'));
});

function client(origin){let cookie='',csrf='';return {
  get:async(p='/api/model')=>{const r=await fetch(origin+p,{headers:{Cookie:cookie}}),set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const body=await r.json();if(body.session)csrf=body.session.csrf;return {status:r.status,...body};},
  post:async(p,body,headers={})=>{const r=await fetch(origin+p,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrf,...headers},body:JSON.stringify(body)}),data=await r.json();if(data.session)csrf=data.session.csrf;return {status:r.status,...data};},
};}
test('same HTTP host serves new default actor, new rule policy and a complete ticket cycle',()=>temporary(async directory=>{
  const app=await createApp({directory,domain:supportDomain,clock:()=>now,seed:false});try{
    const c=client(app.origin);let a=await c.get();assert.equal(a.model.actor.id,'mei');assert.ok(a.session.actors.some(x=>x.label.includes('调度员')));
    const policy=await(await fetch(app.origin+'/policy')).text();assert.equal(policy,supportDomain.policy);
    a=await c.post('/api/commands',report());assert.equal(a.status,200);const id=a.receipt.record;
    await c.post('/api/demo/session',{actor:'qiao'});a=await c.post('/api/commands',request('assign-work',{ticket:id,engineer:'han',due:'2026-11-14'},1));assert.equal(a.status,200);
    await c.post('/api/demo/session',{actor:'han'});a=await c.post('/api/commands',request('submit-solution',{ticket:id,solution:'已修复网络参数并验证连接可用。'},2));assert.equal(a.status,200);
    await c.post('/api/demo/session',{actor:'mei'});a=await c.post('/api/commands',request('confirm-solution',{ticket:id},3));assert.equal(a.status,200);assert.equal((await app.store.read()).tickets[0].status,'closed');
    const read=await c.get(),snapshot=await c.get('/api/snapshot'),{status,...raw}=snapshot;assert.equal(read.model.knowledge.sources[0].sha256,crypto.createHash('sha256').update(canonical(raw)).digest('hex'));
  }finally{await app.close();}
}));
test('HTTP authority and CSRF do not become weaker under another domain adapter',()=>temporary(async directory=>{
  const app=await createApp({directory,domain:supportDomain,clock:()=>now,seed:false});try{
    const c=client(app.origin);await c.get();assert.equal((await c.post('/api/commands',report(),{Origin:'https://example.invalid'})).status,403);
    assert.equal((await c.post('/api/commands',{...report(),actor:'qiao'})).status,400);assert.equal((await app.store.read()).revision,0);
  }finally{await app.close();}
}));
test('two local domains use different cookie names so the browser does not clobber identities',()=>temporary(async directory=>{
  const equipment=await createApp({directory:path.join(directory,'equipment'),domain:equipmentDomain,clock:()=>now}),support=await createApp({directory:path.join(directory,'support'),domain:supportDomain,clock:()=>now});
  try{
    const a=await fetch(equipment.origin+'/api/model'),aBody=await a.json(),aCookie=a.headers.get('set-cookie').split(';')[0];
    const b=await fetch(support.origin+'/api/model'),bCookie=b.headers.get('set-cookie').split(';')[0];assert.notEqual(aCookie.split('=')[0],bCookie.split('=')[0]);
    const cookies=aCookie+'; '+bCookie;
    await fetch(equipment.origin+'/api/demo/session',{method:'POST',headers:{Cookie:cookies,Origin:equipment.origin,'Content-Type':'application/json','X-CSRF-Token':aBody.session.csrf},body:JSON.stringify({actor:'zhou'})});
    const again=await(await fetch(equipment.origin+'/api/model',{headers:{Cookie:cookies}})).json();const other=await(await fetch(support.origin+'/api/model',{headers:{Cookie:cookies}})).json();
    assert.equal(again.model.actor.id,'zhou');assert.equal(other.model.actor.id,'mei');
  }finally{await equipment.close();await support.close();}
}));
