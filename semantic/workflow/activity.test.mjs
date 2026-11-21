import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,execute,modelFor} from './domain.mjs';
import {validateModel} from './contract.mjs';
import {planActivity,renderActivity} from './activity.mjs';
import {renderCommand} from './command-renderer.mjs';
const now='2026-11-12T07:00:00Z';let seq=0;
const command=(state,actor,id,inputs)=>execute(state,actor,{commandId:id,inputs,expectedRevision:state.revision,idempotencyKey:'activity-test-'+(++seq)},now);
function fixture(){
  let a=command(initialState(now,false),'lin','request-loan',{asset:'camera',purpose:'摄影采访',due:'2026-11-19'}),state=a.state,held=a.receipt.record;
  state=command(state,'zhou','approve-loan',{loan:held}).state;
  a=command(state,'lin','request-loan',{asset:'recorder',purpose:'录音采访',due:'2026-11-19'});state=a.state;const pending=a.receipt.record;
  a=command(state,'lin','request-loan',{asset:'projector',purpose:'演示报告',due:'2026-11-20'});state=a.state;const declined=a.receipt.record;
  state=command(state,'zhou','reject-loan',{loan:declined,reason:'设备需要例行检修'}).state;
  return {state,held,pending,declined};
}
test('server capability model excludes other roles rather than rendering forbidden tabs',()=>{
  const {state}=fixture(),borrower=modelFor(state,'lin',now),reviewer=modelFor(state,'zhou',now);
  assert.deepEqual(borrower.commands.map(c=>c.id),['request-loan','cancel-loan','return-loan']);assert.deepEqual(reviewer.commands.map(c=>c.id),['approve-loan','reject-loan']);
  assert.throws(()=>command(state,'lin','approve-loan',{loan:state.loans.find(l=>l.status==='pending').id}),e=>e.code==='FORBIDDEN');
});
test('current responsibilities precede declined decisions and waiting requests',()=>{
  const {state,held,pending,declined}=fixture(),plan=planActivity(modelFor(state,'lin',now));
  assert.deepEqual(plan.groups.map(g=>g.id),['responsibilities','declined','awaiting']);
  assert.equal(plan.groups[0].items[0].record.id,held);assert.equal(plan.groups[1].items[0].record.id,declined);assert.equal(plan.groups[2].items[0].record.id,pending);
  assert.deepEqual(plan.groups[0].items[0].relation.due,{date:'2026-11-19',timeZone:'Asia/Shanghai'});assert.equal(plan.groups[1].items[0].relation.reason,'设备需要例行检修');
});
test('reviewer sees requests awaiting their decision, not other people responsibilities',()=>{
  const {state,pending}=fixture(),plan=planActivity(modelFor(state,'zhou',now));
  assert.deepEqual(plan.groups.map(g=>g.id),['to-decide']);assert.equal(plan.groups[0].items[0].record.id,pending);assert.deepEqual(plan.globalCommands,[]);
});
test('object actions bind stable identity and remove irrelevant object selection',()=>{
  const {state,held}=fixture(),model=modelFor(state,'lin',now),item=planActivity(model).groups[0].items[0];
  assert.deepEqual(item.actions.map(a=>({id:a.commandId,binding:a.binding})),[{id:'return-loan',binding:{loan:held}}]);
  const html=renderCommand(model,item.actions[0].commandId,{},item.actions[0].binding);assert.ok(html.includes('type="hidden" name="loan"'));assert.ok(!html.includes('<select'));assert.ok(html.includes('便携相机'));
});
test('returned objects leave current responsibilities while full records remain readable',()=>{
  const f=fixture(),state=command(f.state,'lin','return-loan',{loan:f.held}).state,model=modelFor(state,'lin',now),plan=planActivity(model);
  assert.ok(!plan.groups.some(g=>g.id==='responsibilities'));assert.ok(model.knowledge.collections.find(c=>c.id==='loans').records.some(r=>r.id===f.held));
});
test('relationship meaning, not status strings or property order, drives composition',()=>{
  const {state}=fixture(),model=modelFor(state,'lin',now),before=planActivity(model).groups.map(g=>[g.id,g.items.map(i=>i.record.id)]);
  for(const c of model.knowledge.collections){for(const r of c.records)if('status'in r.values)r.values.status='arbitrary-domain-code';}
  model.knowledge.concepts.find(c=>c.id==='loan').properties.reverse();
  assert.deepEqual(planActivity(model).groups.map(g=>[g.id,g.items.map(i=>i.record.id)]),before);assert.ok(renderActivity(model).includes('data-subject-label>便携相机'));
});
test('renamed domain command still attaches to the same object without renderer branches',()=>{
  const {state,held}=fixture(),model=modelFor(state,'lin',now);model.commands.find(c=>c.id==='return-loan').id='fulfill-responsibility';
  const action=planActivity(model).groups[0].items[0].actions[0];assert.equal(action.commandId,'fulfill-responsibility');assert.deepEqual(action.binding,{loan:held});
});
test('ambiguous reference roles are never automatically bound to the same object',()=>{
  const {state}=fixture(),model=modelFor(state,'lin',now),cmd=model.commands.find(c=>c.id==='return-loan');cmd.input.push({...cmd.input[0],id:'other-loan',label:'另一个业务对象'});
  const plan=planActivity(model);assert.equal(plan.groups[0].items[0].actions.length,0);assert.ok(plan.globalCommands.some(c=>c.id===cmd.id));
});
for(const [name,mutate]of [
  ['layout inside relationship',m=>m.relationships[0].layout='hero'],['priority disguised as relationship metadata',m=>m.relationships[0].priority=100],
  ['unresolved subject',m=>m.relationships[0].subject.record='missing'],['missing business name',m=>delete m.relationships[0].subject.label],
  ['invalid obligation date',m=>m.relationships[0].due='2026-02-31'],['empty decision reason',m=>m.relationships.find(r=>r.kind==='decision').reason=''],
])test('relationship contract rejects '+name,()=>{const {state}=fixture(),m=modelFor(state,'lin',now);mutate(m);assert.equal(validateModel(m).ok,false);});
test('a stale bound object cannot silently become another selected target',()=>{
  const {state,held}=fixture(),model=modelFor(state,'lin',now);model.commands.find(c=>c.id==='return-loan').input[0].candidates=[];
  const html=renderCommand(model,'return-loan',{}, {loan:held});assert.ok(html.includes('data-executable="false"'));assert.ok(html.includes('<fieldset disabled>'));assert.ok(html.includes('value="'+held+'"'));
});
test('small and large datasets retain relationship semantics and chosen policy',()=>{
  const {state}=fixture(),m=modelFor(state,'lin',now);for(const policy of ['reading','analytical']){const html=renderActivity(m,policy);assert.ok(html.includes('activity-items '+policy));assert.equal((html.match(/data-relationship=/g)||[]).length,3);}
});
