import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {canonical,validate,compile,obligations,verify} from './core.mjs';
import {render} from './projection.mjs';
import {RESERVED,VOCAB,COMPOSITES} from '../m1/model-lib.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const models=['ni-rates','bank-holidays','earthquake-events'].map(n=>read('models/'+n+'.json'));
const clone=structuredClone;
const change=(f)=>{const m=clone(models[0]);f(m);return m;};
for(const m of models)test(m.id+': valid, deterministic, both policies accept identical semantic plans',()=>{
  assert.equal(validate(m).ok,true);
  for(const t of m.tasks){const a=compile(m,t.id);assert.equal(canonical(a),canonical(compile(m,t.id)));assert.notEqual(render(a,'analytical'),render(a,'reading'));assert.equal(render(a),render(a));}
});
for(const [name,mutate] of [
  ['root layout',m=>m.layout='banner'],['nested presentation',m=>m.collections[0].columns=4],['task component',m=>m.tasks[0].verb='table'],
  ['unknown field',m=>m.collections[0].records[0].values.shadow=1],['missing fact',m=>delete m.collections[0].records[0].values.category],
  ['duplicate record identity',m=>m.collections[0].records[1].id=m.collections[0].records[0].id],['dangling task subject',m=>m.tasks[0].subject='missing'],
  ['dangling context',m=>m.tasks[0].context.push('missing')],['dangling relation',m=>m.relations[0].to='missing'],
  ['invalid source',m=>m.sources[0].url='javascript:alert(1)'],['forged source hash shape',m=>m.sources[0].sha256='short'],
  ['invalid field type',m=>m.concepts[0].properties[0].type='button'],['unknown ordering',m=>m.collections[0].order.by='grid'],
  ['cyclic task prerequisites',m=>m.tasks[0].requires=[m.tasks[0].id]],['missing task dependency',m=>m.tasks[0].requires=['missing']],
  ['extra relation metadata',m=>m.relations[0].align='horizontal'],['null nested collection',m=>m.collections[0]=null],
  ['malformed property array',m=>m.concepts[0].properties=null],['unknown coverage',m=>m.collections[0].coverage.kind='infinite-scroll'],
])test('rejects '+name,()=>assert.equal(validate(change(mutate)).ok,false));
test('validator is total on malformed JSON structures',()=>{
  for(const x of [null,[],3,'x',{},true,{...models[0],tasks:[null]},{...models[0],sources:[3]},{...models[0],collections:'x'}])assert.equal(validate(x).ok,false);
});
test('domain extension needs no change to engine vocabularies',()=>{
  const m=change(m=>{m.concepts[0].properties.push({id:'contract-region',label:'合同地区',type:'text'});for(const r of m.collections[0].records)r.values['contract-region']='地区甲';m.tasks[0].fields.push('contract-region');});
  assert.equal(validate(m).ok,true);assert.equal(compile(m,m.tasks[0].id).records[0].values['contract-region'],'地区甲');
});
test('null is unknown; zero and empty text remain distinct known values',()=>{
  const m=clone(models[2]);m.collections[0].records[0].values.magnitude=0;m.collections[0].records[1].values.magnitude=null;m.collections[0].records[0].values.place='';
  assert.equal(validate(m).ok,true);const o=obligations(compile(m,m.tasks[0].id));assert.ok(o.facts.some(f=>f.value===0));assert.ok(o.facts.some(f=>f.value===null));assert.ok(o.facts.some(f=>f.value===''));
});
test('query is a runtime value, does not mutate domain model or completeness claim',()=>{
  const m=models[0],before=canonical(m);const p=compile(m,m.tasks[0].id,{category:'A'});assert.equal(p.records.length,1);assert.equal(p.records[0].values.category,'A');assert.equal(p.collection.total,16);assert.equal(canonical(m),before);
  assert.equal(compile(m,m.tasks[0].id,{category:'not-present'}).records.length,0);
  assert.throws(()=>compile(m,m.tasks[0].id,{layout:'grid'}));assert.throws(()=>compile(m,m.tasks[0].id,[]));
});
test('7 to 8 records does not invent a new semantic region or rendering policy',()=>{
  const m=clone(models[2]);m.collections[0].records=m.collections[0].records.slice(0,7);const a=compile(m,m.tasks[0].id);
  const next=clone(m.collections[0].records[0]);next.id='another-event';m.collections[0].records.push(next);const b=compile(m,m.tasks[0].id);
  for(const key of ['task','fields','statements','relations','sources'])assert.equal(canonical(a[key]),canonical(b[key]));
  assert.equal(a.records.length,7);assert.equal(b.records.length,8);assert.ok(render(a,'reading').includes('data-policy="reading"'));assert.ok(render(b,'reading').includes('data-policy="reading"'));
});
test('long text does not silently switch the explicitly selected policy',()=>{
  const m=clone(models[2]);m.collections[0].records[0].values.place='很长的地点说明'.repeat(250);const p=compile(m,m.tasks[0].id);
  assert.ok(render(p,'analytical').includes('data-policy="analytical"'));assert.ok(render(p,'reading').includes('data-policy="reading"'));
});
const expected=obligations(compile(models[0],models[0].tasks[0].id));
test('rejects owner swap with identical global value multiset',()=>{
  const bad=clone(expected),a=bad.facts.find(f=>f.record==='employee-a'&&f.property==='middle-band'),b=bad.facts.find(f=>f.record==='employee-b'&&f.property==='middle-band');
  [a.value,b.value]=[b.value,a.value];assert.equal(canonical(expected.facts.map(f=>f.value).sort()),canonical(bad.facts.map(f=>f.value).sort()));assert.equal(verify(expected,bad).ok,false);
});
for(const [name,mutate] of [
  ['qualifying context loss',o=>o.statements=[]],['qualification relation loss',o=>o.relations=[]],['source loss',o=>o.sources=[]],
  ['record reordering',o=>o.recordOrder.reverse()],['wrong unit',o=>o.fields[1].unit='USD'],['forged completeness',o=>o.collection.coverage.kind='partial'],
  ['duplicate observation',o=>o.facts.push(o.facts[0])],['missing observation',o=>o.facts.pop()],['task change',o=>o.task.verb='inspect'],
])test('obligation checker rejects '+name,()=>{const bad=clone(expected);mutate(bad);assert.equal(verify(expected,bad).ok,false);});
test('source bytes match recorded SHA-256 for all three examples',()=>{
  for(const m of models)for(const s of m.sources)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,s.artifact))).digest('hex'),s.sha256);
});
test('NI exact labels and every cell agree with separately authored legacy model',()=>{
  const legacy=JSON.parse(fs.readFileSync(path.join(root,'../m1/curated/gov-uk/ni-rates-letters.json'),'utf8'));
  for(const [i,name] of ['employee-rates','employer-rates'].entries()){
    const c=models[0].collections[i],concept=models[0].concepts[i];assert.equal(c.records.length,16);
    const sourceRows=legacy[name]._items.map(r=>Object.values(r._fields).map(v=>v.text));
    assert.deepEqual(c.records.map(r=>concept.properties.map(f=>r.values[f.id])),sourceRows);
  }
});
test('holidays preserve exact source values in the declared jurisdiction/year scope',()=>{
  const events=read('sources/bank-holidays.json')['england-and-wales'].events.filter(e=>e.date.startsWith('2026'));
  assert.deepEqual(models[1].collections[0].records.map(r=>r.values),events.map(e=>({name:e.title,date:e.date,division:'England and Wales',notes:e.notes})));
});
test('all USGS response events retain identity-correlated place, time, magnitude and depth',()=>{
  const features=read('sources/earthquakes.json').features,records=models[2].collections[0].records;
  assert.equal(records.length,features.length);assert.ok(records.length>0);
  for(const f of features){const r=records.find(r=>r.id==='quake-'+f.id.toLowerCase().replace(/[^a-z0-9-]/g,'-'));assert.deepEqual(r.values,{place:f.properties.place,occurred:new Date(f.properties.time).toISOString(),magnitude:f.properties.mag,depth:f.geometry.coordinates[2]});}
});
test('audit covers every current reserved key, role, verb and composite',()=>{
  const entries=read('legacy-audit.json'),ids=new Set(entries.map(r=>r.id));assert.equal(ids.size,entries.length);
  for(const n of RESERVED)assert.ok(ids.has('reserved/'+n));
  for(const [g,names]of Object.entries(VOCAB.roles))for(const n of names)assert.ok(ids.has('role:'+g+'/'+n));
  for(const n of VOCAB.verbs)assert.ok(ids.has('verb/'+n));for(const n of Object.keys(COMPOSITES.composites))assert.ok(ids.has('composite/'+n));
});
test('HTML content and attribute injection are escaped',()=>{
  const m=clone(models[1]);m.collections[0].records[0].values.name='<img src=x onerror=alert(1)>';m.tasks[0].purpose='</h2><script>alert(1)</script>';
  const html=render(compile(m,m.tasks[0].id));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));
});
test('unknown policy is refused instead of silently choosing a fallback',()=>assert.throws(()=>render(compile(models[0],models[0].tasks[0].id),'banner')));
test('invalid calendar dates are rejected instead of normalized into another month',()=>{
  const m=clone(models[1]);m.collections[0].records[0].values.date='2026-02-31';assert.equal(validate(m).ok,false);
});
test('inline metadata cannot prematurely terminate offline script',()=>{
  const build=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');
  assert.equal((build.match(/<script\b/g)||[]).length,1);assert.equal((build.match(/<\/script>/g)||[]).length,1);
  assert.ok(!build.includes('src="./app.mjs"'));assert.ok(!build.includes('href="./style.css"'));
});
