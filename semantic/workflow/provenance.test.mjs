import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState as equipmentState,execute as equipmentExecute,modelFor as equipmentModel,snapshot as equipmentSnapshot} from './domain.mjs';
import {initialState as supportState,execute as supportExecute,modelFor as supportModel,snapshot as supportSnapshot} from '../experiments/support/domain.mjs';
const now='2026-11-12T07:00:00Z';
const envelope=(commandId,inputs,s)=>({commandId,inputs,expectedRevision:s.revision,idempotencyKey:crypto.randomUUID()});
function checkParticipants(model,data){
  const people=new Map(data.people.map(p=>[p.id,p.label]));assert.equal(people.get(model.actor.id),model.actor.label);
  for(const r of model.relationships){for(const p of [r.owner,r.requester,r.recipient,...(r.respondents??[])].filter(Boolean))assert.equal(people.get(p.id),p.label,'source participant '+p.id);}
}
test('equipment snapshot resolves every displayed participant without exposing unrelated private records',()=>{
  let s=equipmentState(now);const result=equipmentExecute(s,'lin',envelope('request-loan',{asset:'camera',purpose:'核对显示姓名的来源归属',due:'2026-11-14'},s),now);s=result.state;
  for(const a of s.actors){const data=equipmentSnapshot(s,a.id),m=equipmentModel(s,a.id,now);checkParticipants(m,data);const names=new Map(data.people.map(p=>[p.id,p.label]));
    const people=m.knowledge.collections.find(c=>c.id==='people').records;
    for(const r of m.knowledge.collections.find(c=>c.id==='loans').records){const raw=data.loans.find(l=>l.id===r.id);assert.equal(r.values.borrower,raw.borrowerId);assert.equal(people.find(p=>p.id===r.values.borrower).label,names.get(raw.borrowerId));assert.equal(r.values.equipment,raw.assetId);}
    for(const r of m.knowledge.collections.find(c=>c.id==='history').records)assert.equal(r.values.actor,data.events.find(e=>e.id===r.id).actorId);
  }
  const data=equipmentSnapshot(s,'chen');assert.ok(!data.loans.some(l=>l.borrowerId==='lin'));assert.ok(!data.people.some(p=>p.id==='lin'));
});
test('support snapshot contains named sources for reporter, responder, owner and historical solution author',()=>{
  let s=supportState(now,false);const run=(actor,commandId,inputs)=>{const r=supportExecute(s,actor,envelope(commandId,inputs,s),now);s=r.state;return r.receipt.record;};
  const id=run('mei','submit-report',{category:'category-apps',title:'来源核对',problem:'核对参与者身份与显示姓名是否有快照依据。'});
  for(const a of s.actors)checkParticipants(supportModel(s,a.id,now),supportSnapshot(s,a.id));
  run('qiao','assign-work',{ticket:id,engineer:'han',due:'2026-11-14'});run('han','submit-solution',{ticket:id,solution:'已经修复并提供明确的解决依据。'});run('mei','reopen-work',{ticket:id,feedback:'仍需处理另一个复现条件，请继续排查。'});run('qiao','adjust-owner',{ticket:id,engineer:'xu'});
  for(const a of s.actors){const data=supportSnapshot(s,a.id),m=supportModel(s,a.id,now);checkParticipants(m,data);const names=new Map(data.people.map(p=>[p.id,p.label]));
    assert.ok(!m.knowledge.tasks.some(t=>['categories','engineers'].includes(t.subject)));
    for(const r of m.knowledge.collections.find(c=>c.id==='tickets').records)assert.equal(r.values.reporter,names.get(data.tickets.find(t=>t.id===r.id).reporterId));
    for(const r of m.knowledge.collections.find(c=>c.id==='solutions').records){const author=data.tickets.flatMap(t=>t.solutions).find(x=>x.id===r.id).authorId;assert.equal(r.values.author,names.get(author));}
  }
  const former=supportSnapshot(s,'han');assert.equal(former.tickets.length,0);assert.deepEqual(former.people.map(p=>p.id),['han']);
});
test('scoped record identities preserve asset and person references even when their raw IDs and names coincide',()=>{
  const s=equipmentState(now,false);s.assets[0].id='lin';s.assets[0].name='林澄';
  const result=equipmentExecute(s,'lin',envelope('request-loan',{asset:'lin',purpose:'核对跨集合身份的区分',due:'2026-11-14'},s),now),m=equipmentModel(result.state,'lin',now),loan=m.knowledge.collections.find(c=>c.id==='loans').records[0],fields=m.knowledge.concepts.find(c=>c.id==='loan').properties;
  assert.equal(loan.values.equipment,'lin');assert.equal(loan.values.borrower,'lin');assert.equal(fields.find(f=>f.id==='equipment').collection,'assets');assert.equal(fields.find(f=>f.id==='borrower').collection,'people');
  assert.ok(!m.knowledge.tasks.some(t=>t.subject==='people'),'resolver facts do not invent a user catalog task');
});
