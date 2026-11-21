import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,validate,obligations,verify} from './core.mjs';
// A span exists because one business quantity (a rate band, a price range, a bracket)
// could not be stated as one fact: it needed two numbers, and its open end had no
// spelling other than null, which already means unknown. See docs and the 659 case.
const fixture=()=>({version:'0.5',id:'span-query',label:'Bands',description:'Bands of weekly pay with their rates.',sources:[{id:'source',url:'https://example.org/rates',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'rates.json',scope:'Three published bands.'}],
  concepts:[{id:'band',label:'Band',properties:[{id:'name',label:'Name',type:'text'},{id:'pay',label:'Weekly pay',type:'span',unit:'GBp'},{id:'rate',label:'Rate',type:'number',unit:'basis-points'}]}],
  collections:[{id:'bands',label:'Bands',concept:'band',source:'source',order:{by:'pay',direction:'ascending',meaning:'Lowest pay first.'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Three bands.'},
    records:[{id:'b1',label:'first',values:{name:'first',pay:{from:12900,to:24200},rate:0}},{id:'b2',label:'second',values:{name:'second',pay:{from:24201,to:96700},rate:800}},{id:'b3',label:'third',values:{name:'third',pay:{from:96701,open:true},rate:200}}]}],
  statements:[],relations:[],tasks:[{id:'find',purpose:'Find the band for a weekly figure',verb:'lookup',subject:'bands',fields:['name','pay','rate'],context:[],requires:[]}],assets:[],actions:[]});
const bandsFor=(model,weekly)=>compile(model,'find',{pay:{contains:weekly}}).records.map(r=>r.id);

test('one pay figure is one condition and selects exactly one band',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);
  assert.deepEqual(bandsFor(model,12900),['b1']);assert.deepEqual(bandsFor(model,24200),['b1']);
  assert.deepEqual(bandsFor(model,24201),['b2']);assert.deepEqual(bandsFor(model,96700),['b2']);
  assert.deepEqual(bandsFor(model,96701),['b3']);
  assert.deepEqual(bandsFor(model,100000),['b3']);assert.deepEqual(bandsFor(model,5000000),['b3']);
  assert.deepEqual(bandsFor(model,12899),[],'below every band is empty, not a zero rate');
});

test('an open end is its own state, and unknown is still unknown',()=>{
  const model=fixture();
  model.collections[0].records[1].values.pay=null;
  assert.equal(validate(model).ok,true,'an unrecorded band is legal');
  assert.deepEqual(bandsFor(model,50000),[],'an unrecorded band never answers a containment query');
  assert.notDeepEqual(compile(model,'find',{}).records.find(r=>r.id==='b2').values.pay,{from:96701,open:true});
  const open=structuredClone(fixture()).collections[0].records[2];
  assert.deepEqual(open.values.pay,{from:96701,open:true},'the open band keeps its own shape');
});

test('malformed spans are rejected, including the ways an open end might be faked',()=>{
  const bad=span=>{const model=fixture();model.collections[0].records[2].values.pay=span;return validate(model).ok;};
  assert.equal(bad({from:96701,to:null}),false,'null cannot stand in for an open end');
  assert.equal(bad({from:96701,open:'true'}),false,'open must be the boolean true');
  assert.equal(bad({from:96701}),false,'a span needs either an end or an open marker');
  assert.equal(bad({from:96701,to:96800,open:true}),false,'a span cannot be both closed and open');
  assert.equal(bad({from:96800,to:96701}),false,'a span cannot end before it starts');
  assert.equal(bad({from:Infinity,open:true}),false,'bounds must be finite');
  assert.equal(bad({from:'96701',open:true}),false,'bounds must be numbers');
  assert.equal(bad([96701]),false,'a span is not a list');
  const unitless=fixture();delete unitless.concepts[0].properties.find(p=>p.id==='pay').unit;
  assert.equal(validate(unitless).ok,false,'a span without a unit cannot be compared to a quantity');
  const old=fixture();old.version='0.4';assert.equal(validate(old).ok,false,'spans are a 0.5 construct');
});

test('the query must name a real quantity, once, with the span operator only',()=>{
  const model=fixture();
  for(const q of [{pay:{contains:'50000'}},{pay:{contains:null}},{pay:{contains:Infinity}},{pay:{lte:50000}},{pay:{contains:50000,gte:0}},{pay:{}},{pay:[50000]}])assert.throws(()=>compile(model,'find',q),'rejects '+JSON.stringify(q));
  assert.throws(()=>compile(model,'find',{rate:{contains:50000}}),'contains is not a numeric operator');
});

test('a span keeps one obligation and the page cannot silently close the open end',()=>{
  // No query, so all three bands are in the plan and the open one is actually present.
  const model=fixture(),before=structuredClone(model),plan=compile(model,'find',{}),expected=obligations(plan);
  const fact=expected.facts.find(f=>f.record==='b2'&&f.property==='pay');
  assert.deepEqual(fact.value,{from:24201,to:96700},'the span stays one fact, not two');
  assert.deepEqual(model,before,'compiling does not mutate knowledge');
  const altered=structuredClone(expected),target=altered.facts.find(f=>f.record==='b3'&&f.property==='pay');
  target.value={from:96701,to:96700};
  assert.equal(verify(expected,altered).ok,false,'closing an open band is a semantic change');
  assert.equal(verify(expected,structuredClone(expected)).ok,true);
});
