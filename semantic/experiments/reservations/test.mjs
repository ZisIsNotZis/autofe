import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {initialState,modelFor,execute,reservationDomain,snapshot,assertState} from './domain.mjs';
import {canonical,compile} from '../../core.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {createStore} from '../../workflow/store.mjs';
import {planActivity} from '../../workflow/activity.mjs';
const now='2026-11-12T07:00:00Z';
const request=(commandId,inputs,revision,key=crypto.randomUUID())=>({commandId,inputs,expectedRevision:revision,idempotencyKey:key});
const input=(patch={})=>({room:'room-atlas',attendees:2,'needs-step-free':false,title:'设计讨论',start:'2026-11-12T08:00:00Z',end:'2026-11-12T09:00:00Z',...patch});
const reserve=(s,actor='iris',patch={},time=now)=>execute(s,actor,request('reserve-space',input(patch),s.revision),time);
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-reservation-test-'));try{return await fn(dir);}finally{if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('autofe-reservation-test-'))throw Error('Unsafe cleanup');await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});}}
test('new domain creates valid models using only the current language',()=>{const s=initialState(now);for(const a of s.actors)assert.equal(validateModel(modelFor(s,a.id,now)).ok,true);});
test('positive interval is checked by the same declarative rule on client and server',()=>{
  const s=initialState(now),m=modelFor(s,'iris',now);assert.equal(validateInputs(m,'reserve-space',input({end:'2026-11-12T07:30:00Z'})).ok,false);
  assert.throws(()=>reserve(s,'iris',{end:'2026-11-12T08:00:00Z'}),e=>e.code==='INVALID_INPUT');assert.equal(s.revision,0);
});
test('offsets compare actual instants, including ordering in read projections',()=>{
  let s=reserve(initialState(now),'iris',{start:'2026-11-12T16:00:00+08:00',end:'2026-11-12T17:00:00+08:00'}).state;
  assert.throws(()=>reserve(s,'rui',{start:'2026-11-12T08:30:00Z',end:'2026-11-12T09:30:00Z'}),e=>e.code==='ROOM_OCCUPIED');
  s=reserve(s,'iris',{room:'room-lumen',start:'2026-11-12T07:30:00Z',end:'2026-11-12T07:45:00Z'}).state;
  const plan=compile(modelFor(s,'iris',now).knowledge,'inspect-bookings');assert.equal(plan.records[0].values.start,'2026-11-12T07:30:00Z');assert.equal(plan.records[1].values.start,'2026-11-12T16:00:00+08:00');
});
for(const [name,start,end,conflicts]of [
  ['inside','08:15','08:45',true],['contains','07:30','09:30',true],['left overlap','07:30','08:30',true],['right overlap','08:30','09:30',true],['equal','08:00','09:00',true],['left adjacency','07:30','08:00',false],['right adjacency','09:00','10:00',false],
])test('half-open time intervals: '+name,()=>{
  const s=reserve(initialState(now)).state,run=()=>reserve(s,'rui',{start:'2026-11-12T'+start+':00Z',end:'2026-11-12T'+end+':00Z'});if(conflicts)assert.throws(run,e=>e.code==='ROOM_OCCUPIED');else assert.equal(run().state.bookings.length,2);
});
test('another room can use the same interval',()=>{const s=reserve(initialState(now)).state;assert.equal(reserve(s,'rui',{room:'room-lumen'}).state.bookings.length,2);});
test('occupancy is public while another person’s title, ownership and events remain private',()=>{
  const a=reserve(initialState(now),'iris',{title:'未发布的私人议题'}),data=snapshot(a.state,'rui'),m=modelFor(a.state,'rui',now);assert.equal(data.occupancy.length,1);assert.equal(data.bookings.length,0);assert.equal(data.events.length,0);assert.ok(!canonical(m).includes('未发布的私人议题'));assert.ok(!canonical(data.occupancy).includes('organizer'));
  assert.throws(()=>execute(a.state,'rui',request('cancel-reservation',{booking:a.receipt.record},1),now));
});
test('cancel releases the interval without deleting the original agreement or ledger',()=>{
  const a=reserve(initialState(now)),b=execute(a.state,'iris',request('cancel-reservation',{booking:a.receipt.record},1),now),c=reserve(b.state,'rui');
  assert.equal(c.state.bookings[0].status,'cancelled');assert.equal(c.state.bookings[0].start,'2026-11-12T08:00:00Z');assert.equal(c.state.bookings.length,2);assert.equal(c.state.events.length,3);assertState(c.state);
});
test('elapsed time changes attention without inventing a completed event',()=>{
  const a=reserve(initialState(now)),before=canonical(a.state);assert.equal(planActivity(modelFor(a.state,'iris',now)).groups[0].items[0].relation.due.instant,'2026-11-12T09:00:00Z');assert.equal(planActivity(modelFor(a.state,'iris','2026-11-12T09:00:00Z')).groups.length,0);assert.equal(canonical(a.state),before);
  assert.throws(()=>execute(a.state,'iris',request('cancel-reservation',{booking:a.receipt.record},1),'2026-11-12T08:00:00Z'));
});
test('current time and booking horizon are rechecked at commit',()=>{
  const s=initialState(now);for(const patch of [{start:'2026-11-12T06:59:59Z'},{end:'2026-11-20T08:00:00Z'},{start:'2026-11-12T08:00:00'}])assert.throws(()=>reserve(s,'iris',patch),e=>e.code==='INVALID_INPUT');
});
test('same key replays the same reservation; changed intent is refused',()=>{
  const s=initialState(now),r=request('reserve-space',input(),0,'reservation-replay'),a=execute(s,'iris',r,now),b=execute(a.state,'iris',r,now);assert.equal(b.changed,false);assert.equal(a.receipt.id,b.receipt.id);assert.equal(b.state.bookings.length,1);
  assert.throws(()=>execute(a.state,'iris',{...r,inputs:input({title:'另一场讨论'})},now),e=>e.code==='KEY_REUSED');
});
test('two concurrent users cannot reserve the same space twice; restart retains the winner',()=>temporary(async directory=>{
  let store=await createStore(directory,{domain:reservationDomain,clock:()=>now});const results=await Promise.allSettled(['iris','rui'].map(actor=>store.apply(actor,request('reserve-space',input(),0))));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.code,'STALE_MODEL');await store.close();
  store=await createStore(directory,{domain:reservationDomain,clock:()=>now});try{assert.equal((await store.read()).bookings.length,1);await assert.rejects(store.apply('rui',request('reserve-space',input(),1)),e=>e.code==='ROOM_OCCUPIED');}finally{await store.close();}
}));
