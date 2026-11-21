import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compile} from './core.mjs';
import {renderText} from './text-projection.mjs';
import {exportModel} from './export.mjs';
import {initialState,execute,modelFor} from './experiments/reservations/domain.mjs';
const load=name=>JSON.parse(fs.readFileSync(new URL('./models/'+name+'.json',import.meta.url),'utf8'));
test('both text channels preserve source-correlated NI cells, context, ordering and provenance',()=>{
  const model=load('ni-rates');for(const task of model.tasks)for(const format of ['text','markdown']){
    const plan=compile(model,task.id),text=renderText(plan,format);let last=-1;
    for(const record of plan.records){const at=text.indexOf(record.id,last+1);assert.ok(at>last);last=at;const next=text.indexOf('\n\n',at),block=text.slice(at,next);for(const field of plan.fields)assert.ok(block.includes(String(record.values[field.id]).replace(/([\\`*_{}\[\]<>#+!|])/g,format==='markdown'?'\\$1':'$1')));}
    assert.ok(text.includes(model.sources[0].sha256));assert.ok(text.includes(plan.collection.coverage.description));for(const s of plan.statements)assert.ok(text.includes(s.text));
  }
});
test('text projection exposes the same stable reference and instant precision as HTML',()=>{
  const now='2026-11-12T07:00:00Z',result=execute(initialState(now),'iris',{commandId:'reserve-space',inputs:{room:'room-atlas',attendees:2,'needs-step-free':false,title:'讨论预约',start:'2026-11-12T16:00:00+08:00',end:'2026-11-12T17:00:00.123+08:00'},expectedRevision:0,idempotencyKey:'text-test'},now),model=modelFor(result.state,'iris',now);
  const text=exportModel(model,'inspect-bookings','text');assert.ok(text.includes('远山 [rooms/room-atlas]'));assert.ok(text.includes('2026-11-12T17:00:00.123+08:00'));assert.ok(text.includes('2026-11-12 17:00:00.123 UTC+08:00'));
});
test('empty and unknown facts stay distinct from zero, and Markdown content is escaped',()=>{
  const model=load('earthquake-events'),record=model.collections[0].records[0];record.values.place='<script>**not a heading**</script>';record.values.magnitude=null;record.values.depth=0;
  const text=exportModel(model,model.tasks[0].id,'markdown');assert.ok(text.includes('\\<script\\>\\*\\*not a heading'));assert.ok(text.includes('未知'));assert.ok(text.includes(': 0'));
});
test('invalid models and unknown output policies cannot silently produce text',()=>{
  assert.throws(()=>exportModel({...load('ni-rates'),layout:'table'},'inspect'));assert.throws(()=>renderText(compile(load('ni-rates'),load('ni-rates').tasks[0].id),'html'));
});
