import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {validate,compile,obligations,canonical,verify} from '../../core.mjs';
import {validate as validateV06} from '../../compat/v06/core.mjs';
import {render} from '../../projection.mjs';
import {renderText} from '../../text-projection.mjs';
const root=new URL('../../',import.meta.url),read=p=>JSON.parse(fs.readFileSync(new URL(p,root),'utf8')),model=read('models/quake-snapshot-story.json');
test('the archived statement-only boundary fails while current mixed evidence compiles',()=>{
  assert.equal(validateV06(model).ok,false);assert.equal(validate(model).ok,true);const plan=compile(model,'understand-snapshot');assert.equal(plan.evidence.length,1);assert.equal(plan.evidence[0].records.length,42);assert.equal(plan.relations.length,4);
});
test('every evidence record is checked against the independent frozen GeoJSON, including identity, units and order',()=>{
  const source=read('sources/earthquakes.json'),plan=compile(model,'understand-snapshot').evidence[0];assert.equal(plan.records.length,source.features.length);assert.equal(plan.fields.find(f=>f.id==='depth').unit,'km');
  for(const f of source.features){const id='quake-'+f.id.toLowerCase().replace(/[^a-z0-9-]/g,'-'),record=plan.records.find(r=>r.id===id);assert.deepEqual(record.values,{place:f.properties.place,occurred:new Date(f.properties.time).toISOString(),magnitude:f.properties.mag,depth:f.geometry.coordinates[2]});}
  assert.deepEqual(plan.records.map(r=>Date.parse(r.values.occurred)),source.features.map(f=>f.properties.time).sort((a,b)=>b-a));
});
test('source hash, snapshot coverage and task-level interpretation boundary remain distinct',()=>{
  const p=compile(model,'understand-snapshot');for(const s of p.sources)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(s.artifact,root))).digest('hex'),s.sha256);
  assert.equal(p.evidence[0].collection.coverage.kind,'snapshot');assert.ok(p.relations.some(r=>r.from==='interpretation-scope'&&r.to===p.task.id&&r.type==='qualifies'));assert.ok(p.relations.some(r=>r.from==='quake-events'&&r.to==='snapshot-claim'&&r.type==='supports'));
});
test('a supporting collection brings its own qualifier without dragging unrelated uses into the story',()=>{
  const m=structuredClone(model);m.statements.push({id:'unrelated',label:'无关的内容',text:'无关的故事。',source:'usgs-feed'});m.relations.push({id:'shared-qualifier',type:'qualifies',from:'quake-title',to:'unrelated'});
  const p=compile(m,'understand-snapshot');assert.ok(p.statements.some(s=>s.id==='quake-title'));assert.ok(!p.statements.some(s=>s.id==='unrelated'));assert.ok(!p.relations.some(r=>r.id==='shared-qualifier'));
});
test('cycles remain finite and do not duplicate data or statements',()=>{
  const m=structuredClone(model);m.relations.push({id:'scope-explanation',type:'explains',from:'snapshot-claim',to:'quake-title'});const p=compile(m,'understand-snapshot');assert.equal(p.evidence.length,1);assert.equal(p.statements.length,4);
});
test('reading and analytical views preserve the same semantic obligations',()=>{
  const p=compile(model,'understand-snapshot');for(const mode of ['reading','analytical']){const html=render(p,mode);assert.ok(html.includes('data-story-evidence="quake-events"'));assert.ok(html.includes('data-story-task="understand-snapshot"'));assert.ok(html.includes('data-property="magnitude"'));}
  const expected=obligations(p),missing=structuredClone(expected);delete missing.evidence;assert.equal(verify(expected,missing).ok,false);
  const wrong=structuredClone(expected);wrong.evidence[0].collection.coverage.kind='complete';assert.equal(verify(expected,wrong).ok,false);
});
test('text and Markdown retain every fact record as structured evidence, not prose serialization',()=>{
  const p=compile(model,'understand-snapshot');for(const format of ['text','markdown']){const text=renderText(p,format);for(const r of p.evidence[0].records)assert.ok(text.includes(r.id));assert.ok(text.includes('quake-events — supports → snapshot-claim'));assert.ok(text.includes(p.evidence[0].collection.coverage.description));}
});
test('the separate inspection task stays scoped to the data rather than pulling its outgoing story uses',()=>{
  const p=compile(model,'inspect-quakes');assert.ok(!p.statements.some(s=>s.id==='snapshot-claim'));assert.ok(!p.relations.some(r=>r.id==='observations-support-claim'));assert.equal(p.records.length,42);
});
test('author ordering does not redefine statement/evidence membership',()=>{
  const m=structuredClone(model);m.statements.reverse();m.relations.reverse();assert.equal(canonical(obligations(compile(m,'understand-snapshot'))),canonical(obligations(compile(model,'understand-snapshot'))));
});
