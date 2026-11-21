import test from 'node:test';
import assert from 'node:assert/strict';
import {validate,compile,obligations,verify} from './core.mjs';
import {renderText} from './text-projection.mjs';
import {render} from './projection.mjs';
const fixture=()=>({version:'0.5',id:'membership-test',label:'Membership',description:'Features belong to a product; they are not ranked.',sources:[{id:'source',url:'https://example.org/product',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'source.html',scope:'Observed feature membership.'}],concepts:[{id:'feature',label:'Feature',properties:[{id:'name',label:'Name',type:'text'},{id:'description',label:'Description',type:'text'}]}],collections:[{id:'features',label:'Features',concept:'feature',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Observed features.'},records:[{id:'a',label:'Alpha',values:{name:'Alpha',description:'Shared planning'}},{id:'b',label:'Beta',values:{name:'Beta',description:'Customer intake'}}]}],statements:[],relations:[],tasks:[{id:'inspect-features',purpose:'Inspect available features',verb:'inspect',subject:'features',fields:['name','description'],context:[],requires:[]}],assets:[],actions:[]});
test('unordered membership and field selection do not invent business rank or column order',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);const plan=compile(model,'inspect-features'),expected=obligations(plan);
  assert.deepEqual(expected.recordSet,['a','b']);assert.equal(expected.recordOrder,undefined);
  const permutation=structuredClone(plan);permutation.records.reverse();permutation.fields.reverse();permutation.task.fields.reverse();assert.equal(verify(expected,obligations(permutation)).ok,true);
  assert.ok(!renderText(plan).includes('undefined'));
  const named=structuredClone(plan);named.records[0].label=named.records[0].values.name='Zeta';const html=render(named,'reading');assert.ok(html.indexOf('data-record="b"')<html.indexOf('data-record="a"'),'Presentation uses readable names rather than technical storage order');
  for(const version of ['0.2','0.3','0.4']){const old=fixture();old.version=version;delete old.assets;delete old.actions;assert.equal(validate(old).ok,false);}
  const ordered=fixture();ordered.collections[0].order={by:'name',direction:'ascending',meaning:'By name.'};const p=compile(ordered,'inspect-features'),reverse=structuredClone(p);reverse.records.reverse();assert.equal(verify(obligations(p),obligations(reverse)).ok,false);
});
