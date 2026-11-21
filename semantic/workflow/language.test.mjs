import test from 'node:test';
import assert from 'node:assert/strict';
import {validInstant,validDeadline,describeDeadline,deadlineOrder} from '../temporal.mjs';
import {validate,compile,obligations} from '../core.mjs';
import {render} from '../projection.mjs';
import {validateModel,validateInputs} from './contract.mjs';
import {eligibleCandidates,evaluatePredicate} from './rules.mjs';
import {renderCommand} from './command-renderer.mjs';
import {renderActivity} from './activity.mjs';
import {initialState,execute,modelFor} from '../experiments/support/domain.mjs';
const now='2026-11-12T07:00:00Z';
function assigned(){
  let state=initialState(now,false);
  const run=(actor,commandId,inputs)=>{const r=execute(state,actor,{commandId,inputs,expectedRevision:state.revision,idempotencyKey:crypto.randomUUID()},now);state=r.state;return r.receipt.record;};
  const id=run('mei','submit-report',{category:'category-apps',title:'同名对象测试',problem:'测试稳定引用和跨对象条件，不依赖姓名判等。'});run('qiao','assign-work',{ticket:id,engineer:'han',due:'2026-11-14'});
  return {state,id,model:modelFor(state,'qiao',now)};
}
for(const value of ['2026-02-30T07:30:00Z','2026-11-12','2026-11-12T07:30:00','2026-11-12T24:00:00Z','2026-11-12T07:60:00Z','2026-11-12T07:30:60Z','2026-11-12T07:30:00-00:00','2026-11-12T07:30:00.1234Z','2026-11-12T07:30:00+24:00'])test('refuses ambiguous or unsupported instant '+value,()=>assert.equal(validInstant(value),false));
test('explicit offsets identify equivalent instants; deadlines preserve original precision',()=>{
  assert.equal(validInstant('2026-11-12T15:30:00+08:00'),true);
  assert.equal(describeDeadline({instant:'2026-11-12T15:30:00+08:00'},now).label,'还有 30 分钟');
  assert.equal(describeDeadline({instant:'2026-11-12T07:00:00Z'},now).label,'现在到期');
  assert.equal(describeDeadline({instant:'2026-11-12T06:59:59Z'},now).overdue,true);
  assert.equal(describeDeadline({instant:'2026-11-12T07:00:01.500Z'},now).text,'2026-11-12T07:00:01.500Z');
});
test('calendar deadlines follow declared zone, including DST and opposite date boundaries',()=>{
  assert.equal(describeDeadline({date:'2026-03-08',timeZone:'America/New_York'},'2026-03-09T03:30:00Z').label,'今天到期');
  assert.equal(describeDeadline({date:'2026-11-12',timeZone:'Asia/Shanghai'},'2026-11-12T17:00:00Z').overdue,true);
  assert.equal(describeDeadline({date:'2026-11-12',timeZone:'America/Los_Angeles'},'2026-11-13T01:00:00Z').overdue,false);
  assert.notEqual(deadlineOrder({date:'2026-11-12',timeZone:'Asia/Shanghai'}),deadlineOrder({instant:'2026-11-12T00:00:00Z'}));
});
test('deadline precision is a closed union, not an arbitrary date-like string',()=>{
  for(const x of ['2026-11-12',{date:'2026-11-12'},{instant:'2026-11-12T00:00:00Z',date:'2026-11-12'},{date:'2026-11-12',timeZone:'not/a-zone'},{date:'2026-02-31',timeZone:'UTC'}])assert.equal(validDeadline(x),false);
});
test('reference labels may be identical; fact identity and inequality remain correct',()=>{
  const {model,id}=assigned(),people=model.knowledge.collections.find(c=>c.id==='engineers');people.records.forEach(r=>{r.label='同名人员';r.values.name='同名人员';});
  assert.equal(validateModel(model).ok,true);assert.equal(validateInputs(model,'adjust-owner',{ticket:id,engineer:'han'}).ok,false);assert.equal(validateInputs(model,'adjust-owner',{ticket:id,engineer:'xu'}).ok,true);
  const plan=compile(model.knowledge,'inspect-tickets'),fact=obligations(plan).facts.find(f=>f.property==='assignee');assert.equal(fact.value,'han');assert.equal(fact.label,'同名人员');
  for(const policy of ['analytical','reading']){const html=render(plan,policy);assert.ok(html.includes('data-reference-label>同名人员'));assert.ok(html.includes('data-reference-id>han'));}
});
test('unknown partial input keeps candidates; selected object excludes only its current owner',()=>{
  const {model,id}=assigned(),command=model.commands.find(c=>c.id==='adjust-owner'),field=command.input.find(f=>f.id==='engineer');
  assert.deepEqual(eligibleCandidates(model,command,field,{}),['han','xu']);assert.deepEqual(eligibleCandidates(model,command,field,{ticket:id}),['xu']);
  assert.equal(evaluatePredicate(model.knowledge,command,command.constraints[0].predicate,{}),null);
  const html=renderCommand(model,command.id,{}, {ticket:id});assert.match(html,/<option value="han"[^>]*disabled/);assert.doesNotMatch(html,/<option value="xu"[^>]*disabled/);
});
for(const [name,mutate]of [
  ['missing target',m=>m.knowledge.concepts.find(c=>c.id==='support-ticket').properties.find(f=>f.id==='assignee').collection='absent'],
  ['dangling value',m=>m.knowledge.collections.find(c=>c.id==='tickets').records[0].values.assignee='missing'],
  ['unnamed target',m=>delete m.knowledge.collections.find(c=>c.id==='engineers').records[0].label],
  ['incompatible reference types',m=>m.commands.find(c=>c.id==='adjust-owner').constraints[0].predicate.right={input:'ticket'}],
  ['unknown property',m=>m.commands.find(c=>c.id==='adjust-owner').constraints[0].predicate.right.property='absent'],
  ['arbitrary code',m=>m.commands.find(c=>c.id==='adjust-owner').constraints[0].predicate={op:'eval',code:'globalThis.pwned=true'}],
  ['UI instruction',m=>m.commands.find(c=>c.id==='adjust-owner').constraints[0].hide=true],
])test('rejects '+name+' before rendering or input evaluation',()=>{const {model}=assigned();mutate(model);assert.equal(validateModel(model).ok,false);assert.equal(validateInputs(model,'adjust-owner',{}).ok,false);});
test('null is unknown, not a usable identity in a cross-object condition',()=>{
  const {model,id}=assigned();model.knowledge.collections.find(c=>c.id==='tickets').records[0].values.assignee=null;
  assert.equal(validate(model.knowledge).ok,true);assert.equal(validateInputs(model,'adjust-owner',{ticket:id,engineer:'xu'}).ok,false);
});
test('typed instant input is checked as an instant rather than lexicographic offset text',()=>{
  const {model}=assigned();model.commands=[{id:'schedule',purpose:'约定时间',availability:{allowed:true,reason:'核对时间范围'},outcome:{code:'scheduled',description:'形成时间约定'},constraints:[],input:[{id:'at',label:'约定时刻',type:'instant',required:true,notBefore:now,notAfter:'2026-11-12T08:00:00Z'}]}];
  assert.equal(validateModel(model).ok,true);assert.equal(validateInputs(model,'schedule',{at:'2026-11-12T15:30:00+08:00'}).ok,true);assert.equal(validateInputs(model,'schedule',{at:'2026-11-12T17:30:00+08:00'}).ok,false);
});
test('activity projection retains exact time and countdown together',()=>{
  const {state}=assigned(),m=modelFor(state,'han',now);m.relationships[0].due={instant:'2026-11-12T15:30:00+08:00'};
  const html=renderActivity(m);assert.ok(html.includes('2026-11-12 15:30 UTC+08:00'));assert.ok(html.includes('还有 30 分钟'));
});
