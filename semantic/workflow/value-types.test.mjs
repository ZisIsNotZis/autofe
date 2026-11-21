import test from 'node:test';
import assert from 'node:assert/strict';
import {validate,compile,canonical,obligations,verify} from '../core.mjs';
import {render,observeValue} from '../projection.mjs';
import {renderText} from '../text-projection.mjs';
import {validateModel,validateInputs} from './contract.mjs';
import {eligibleCandidates,evaluatePredicate} from './rules.mjs';
import {initialState,modelFor,execute,snapshot} from '../experiments/reservations/domain.mjs';
const now='2026-11-12T07:00:00Z';
const input=(patch={})=>({room:'room-atlas',attendees:2,'needs-step-free':false,title:'容量与通行条件',start:'2026-11-12T08:00:00Z',end:'2026-11-12T09:00:00Z',...patch});
const model=()=>modelFor(initialState(now),'iris',now);
const command=m=>m.commands.find(c=>c.id==='reserve-space');
const run=(s,patch={},actor='iris')=>execute(s,actor,{commandId:'reserve-space',inputs:input(patch),expectedRevision:s.revision,idempotencyKey:crypto.randomUUID()},now);

test('malformed or blank visible numbers cannot impersonate zero or unknown facts',()=>{
  for(const value of [NaN,Infinity,-Infinity]){assert.throws(()=>canonical({value}),/finite/);assert.equal(verify({value:null},{value}).ok,false);}
  const visible=(text,unknown=false)=>({dataset:{type:'number',null:String(unknown)},textContent:text});
  for(const text of ['','   ','NaN','Infinity','-Infinity','garbage','1e999'])assert.throws(()=>observeValue(visible(text)),/number/);
  assert.equal(observeValue(visible('0')),0);assert.equal(observeValue(visible('0.30')),0.3);assert.equal(observeValue(visible('未知',true)),null);assert.throws(()=>observeValue(visible('garbage',true)),/unknown/);
});
test('numeric quantities and explicit false persist as facts; public occupancy excludes private requirements',()=>{
  const result=run(initialState(now)),b=result.state.bookings[0];assert.equal(b.attendees,2);assert.equal(b.needsStepFree,false);
  const k=modelFor(result.state,'iris',now).knowledge,plan=compile(k,'inspect-bookings');assert.equal(obligations(plan).facts.find(f=>f.property==='needs-step-free').value,false);
  for(const policy of ['reading','analytical'])assert.match(render(plan,policy),/data-type="boolean" data-null="false">否</);
  assert.match(renderText(plan),/需要无台阶通行.*否/);assert.match(renderText(plan,'markdown'),/使用人数/);
  const publicData=snapshot(result.state,'rui');assert.equal(publicData.bookings.length,0);assert.ok(!canonical(publicData.occupancy).includes('attendees'));assert.ok(!canonical(publicData.occupancy).includes('needsStepFree'));
});
test('same declarative capacity rule filters choices and rejects stale or forged submissions',()=>{
  const m=model(),c=command(m),f=c.input.find(f=>f.id==='room');
  assert.deepEqual(eligibleCandidates(m,c,f,{}),['room-atlas','room-lumen']);
  assert.deepEqual(eligibleCandidates(m,c,f,input({attendees:5})),['room-atlas']);
  assert.equal(validateInputs(m,c.id,input({attendees:5,room:'room-lumen'})).ok,false);
  const s=initialState(now);s.rooms[0].capacity=1;assert.throws(()=>run(s),e=>e.code==='INVALID_INPUT');assert.equal(s.revision,0);
});
test('required boolean accepts false but never string coercions or missing answers',()=>{
  const m=model();assert.equal(validateInputs(m,'reserve-space',input()).ok,true);
  for(const value of ['false','true',0,1,null,'',undefined])assert.equal(validateInputs(m,'reserve-space',input({'needs-step-free':value})).ok,false,String(value));
  for(const value of ['2',0,-1,1.5,Infinity,NaN,null,undefined,9])assert.equal(validateInputs(m,'reserve-space',input({attendees:value})).ok,false,String(value));
});
test('known false, unknown facts and missing answers have distinct rule outcomes',()=>{
  const s=initialState(now);delete s.rooms[0].stepFree;
  const m=modelFor(s,'iris',now),c=command(m),f=c.input.find(f=>f.id==='room'),p=c.constraints.find(r=>r.id==='access-required').predicate;
  assert.equal(evaluatePredicate(m.knowledge,c,p,input({'needs-step-free':true})),null);
  assert.equal(evaluatePredicate(m.knowledge,c,p,input({'needs-step-free':false})),true);
  assert.deepEqual(eligibleCandidates(m,c,f,input({'needs-step-free':true})),[]);
  assert.equal(validateInputs(m,c.id,input({'needs-step-free':true})).ok,false);
  assert.equal(validateInputs(m,c.id,input({'needs-step-free':false})).ok,true);
  assert.equal(evaluatePredicate(m.knowledge,c,p,{}),null);
});
test('legacy records remain unknown without writes, backfilled answers or state reset',()=>{
  const s=run(initialState(now)).state;delete s.bookings[0].attendees;delete s.bookings[0].needsStepFree;delete s.rooms[0].stepFree;
  const before=canonical(s),k=modelFor(s,'iris',now).knowledge;
  assert.equal(k.collections.find(c=>c.id==='bookings').records[0].values.attendees,null);
  assert.equal(k.collections.find(c=>c.id==='bookings').records[0].values['needs-step-free'],null);
  assert.equal(k.collections.find(c=>c.id==='rooms').records[0].values['step-free'],null);assert.equal(canonical(s),before);
});
test('typed literals reject wrong values, unknown keys, incompatible units and invalid ordering',()=>{
  for(const mutate of [
    m=>command(m).constraints[0].predicate.right={literal:{type:'number',value:4,unit:'台'}},
    m=>command(m).constraints[1].predicate.args[0].right.literal.value='false',
    m=>command(m).constraints[1].predicate.args[0].right.literal.widget='checkbox',
    m=>command(m).constraints[1].predicate.args[0].op='lt',
    m=>command(m).input.find(f=>f.id==='attendees').max=Infinity,
    m=>command(m).input.find(f=>f.id==='attendees').integer='yes',
  ]){const m=model();mutate(m);assert.equal(validateModel(m).ok,false);}
  const m=model();command(m).constraints[0].predicate.right={literal:{type:'number',value:4,unit:'人'}};
  assert.equal(validateModel(m).ok,true);assert.equal(validateInputs(m,'reserve-space',input({attendees:5})).ok,false);
});
test('version gates do not silently extend old contracts',()=>{
  const m=model();m.version='0.5';assert.equal(validateModel(m).ok,false);
  const k=model().knowledge;k.version='0.3';assert.equal(validate(k).ok,false);
});
test('zero and false stay typed in facts, queries, comparisons and optional inputs',()=>{
  const m=model(),k=m.knowledge,c=k.collections.find(c=>c.id==='rooms');c.records[0].values.capacity=0;c.records[0].values['step-free']=false;
  assert.equal(validate(k).ok,true);assert.equal(compile(k,'inspect-rooms',{'step-free':false}).records.length,2);
  const f=command(m).input.find(f=>f.id==='attendees');f.min=0;
  assert.equal(validateInputs(m,'reserve-space',input({attendees:0})).ok,true);
  f.required=false;command(m).constraints=command(m).constraints.filter(r=>r.id!=='room-capacity');
  const values=input();delete values.attendees;const checked=validateInputs(m,'reserve-space',values);assert.equal(checked.ok,true);assert.equal(Object.hasOwn(checked.inputs,'attendees'),false);
});
