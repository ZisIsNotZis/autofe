import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,compile,obligations} from './core.mjs';
import {render} from './projection.mjs';
const base=JSON.parse(fs.readFileSync(new URL('./models/reflow-story.json',import.meta.url),'utf8'));
function fixture(){
  const m=structuredClone(base);m.concepts=[{id:'measure',label:'合成身份隔离测试',properties:[{id:'value',label:'测试值',type:'number'}]}];
  const collection=(id,value)=>({id,label:id,concept:'measure',records:[{id:'001/A"<&',values:{value}}],order:{by:'value',direction:'ascending',meaning:'测试值顺序'},coverage:{kind:'partial',asOf:m.sources[0].retrievedAt,description:'合成语法测试，不是来源中的观测事实。'},source:m.sources[0].id});
  m.collections=[collection('first-set',1),collection('second-set',2)];m.relations.push({id:'first-support',type:'supports',from:'first-set',to:'reflow-rule'},{id:'second-support',type:'supports',from:'second-set',to:'reflow-rule'});return m;
}
test('opaque business identities are collection-scoped; schema symbols remain distinct',()=>{
  const m=fixture();assert.equal(validate(m).ok,true);const p=compile(m,'understand-reflow'),o=obligations(p);assert.equal(o.evidence.length,2);assert.equal(o.evidence[0].facts[0].record,o.evidence[1].facts[0].record);assert.notEqual(o.evidence[0].facts[0].value,o.evidence[1].facts[0].value);
  for(const mode of ['reading','analytical']){const html=render(p,mode);assert.ok(html.includes('data-record="001/A&quot;&lt;&amp;"'));assert.ok(!html.includes('data-record="001/A"<&'));}
});
test('duplicate identities in one collection are still rejected',()=>{const m=fixture();m.collections[0].records.push(structuredClone(m.collections[0].records[0]));assert.equal(validate(m).ok,false);});
test('identities are preserved rather than silently trimmed or normalized',()=>{
  for(const id of ['', ' 001','001 ', 'a\nb','a\u0000b']){const m=fixture();m.collections[0].records[0].id=id;assert.equal(validate(m).ok,false,id);}
  const m=fixture();m.collections[0].records[0].id='客户/001';assert.equal(validate(m).ok,true);assert.equal(compile(m,'understand-reflow').evidence.find(p=>p.collection.id==='first-set').records[0].id,'客户/001');
});
