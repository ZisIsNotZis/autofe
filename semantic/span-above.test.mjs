import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,validate,obligations,verify} from './core.mjs';
// #1773: a published table can state a band that begins STRICTLY ABOVE a figure while the band
// below states that same figure as its INCLUSIVE upper end. GOV.UK's top NI band is "Over £967 a
// week" and the band under it ends at £967. The two existing span shapes could not say that:
//   {from:967,open:true}   put 967 in both bands (measured: the engine returned two records)
//   {from:967.01,...}      invented a penny the source never wrote
// `above` is therefore its own state, and these tests hold it to exactly that meaning.
const fixture=(third={above:96700})=>({version:'0.5',id:'span-above',label:'Bands',description:'Bands of weekly pay with their rates.',sources:[{id:'source',url:'https://example.org/rates',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'rates.json',scope:'Three published bands.'}],
  concepts:[{id:'band',label:'Band',properties:[{id:'name',label:'Name',type:'text'},{id:'pay',label:'Weekly pay',type:'span',unit:'GBp'},{id:'rate',label:'Rate',type:'number',unit:'basis-points'}]}],
  collections:[{id:'bands',label:'Bands',concept:'band',source:'source',order:{by:'pay',direction:'ascending',meaning:'Lowest pay first.'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Three bands.'},
    records:[{id:'b1',label:'first',values:{name:'first',pay:{from:12900,to:24200},rate:0}},{id:'b2',label:'second',values:{name:'second',pay:{from:24201,to:96700},rate:800}},{id:'b3',label:'third',values:{name:'third',pay:third,rate:200}}]}],
  statements:[],relations:[],tasks:[{id:'find',purpose:'Find the band for a weekly figure',verb:'lookup',subject:'bands',fields:['name','pay','rate'],context:[],requires:[]}],assets:[],actions:[]});
const bandsFor=(model,weekly)=>compile(model,'find',{pay:{contains:weekly}}).records.map(r=>r.id);

test('a band stated as "over N" does not contain N itself',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);
  assert.deepEqual(bandsFor(model,96700),['b2'],'the figure equal to the stated start belongs to the band BELOW');
  assert.deepEqual(bandsFor(model,96701),['b3']);
  // The whole boundary, both directions: no figure may land in two bands, and none may land in none.
  for(const figure of [12900,24200,24201,96699,96700,96701,500000])assert.equal(bandsFor(model,figure).length,1,'exactly one band for '+figure);
  assert.deepEqual(bandsFor(model,12899),[],'below every band is empty, not a rate');
});

test('the inclusive spelling the engine used before is the defect this state exists to prevent',()=>{
  // The SAME source sentence, written as the only lower-bounded shape that existed: 967 in both.
  const spelledInclusively=fixture({from:96700,open:true});
  assert.equal(validate(spelledInclusively).ok,true,'the old shape is still legal, it just cannot say "over"');
  assert.deepEqual(bandsFor(spelledInclusively,96700),['b2','b3'],'measured: the old spelling returns two bands');
});

test('the ordering is by where a band starts, whatever shape it is written in',()=>{
  const model=fixture();
  // A deliberately scrambled storage order: the open-above band first.
  model.collections[0].records.reverse();
  const plan=compile(model,'find',{});
  assert.deepEqual(plan.records.map(r=>r.id),['b1','b2','b3'],'low band first, including the lower-exclusive one');
});

test('malformed lower-exclusive spans are rejected',()=>{
  const bad=span=>{const model=fixture(span);return validate(model).ok;};
  assert.equal(bad({above:'96700'}),false,'the figure must be a number');
  assert.equal(bad({above:Infinity}),false,'the figure must be finite');
  assert.equal(bad({above:96700,to:99900}),false,'a band cannot be both lower-exclusive and closed');
  assert.equal(bad({above:96700,open:true}),false,'a band cannot be both lower-exclusive and open-ended');
  assert.equal(bad({above:null}),false,'null already means unknown');
  assert.equal(bad({}),false,'a lower-exclusive band still needs its figure');
});

test('the page must show the exclusion, and reading it back cannot turn it into an inclusive band',()=>{
  const model=fixture(),before=structuredClone(model),plan=compile(model,'find',{}),expected=obligations(plan);
  const fact=expected.facts.find(f=>f.record==='b3'&&f.property==='pay');
  assert.deepEqual(fact.value,{above:96700},'the band stays one fact with its own shape');
  assert.deepEqual(model,before,'compiling does not mutate knowledge');
  const widened=structuredClone(expected);
  widened.facts.find(f=>f.record==='b3'&&f.property==='pay').value={from:96700,open:true};
  assert.equal(verify(expected,widened).ok,false,'turning "over 967" into "from 967" is a semantic change');
  assert.equal(verify(expected,structuredClone(expected)).ok,true);
});
