import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,validate,obligations,verify} from './core.mjs';
import {render} from './projection.mjs';
const fixture=()=>({version:'0.5',id:'budget-query',label:'Budget',description:'Compare known reference amounts in their declared unit.',sources:[{id:'source',url:'https://example.org/prices',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'prices.json',scope:'Known and unknown reference prices.'}],concepts:[{id:'product',label:'Product',properties:[{id:'name',label:'Name',type:'text'},{id:'price',label:'Reference starting price',type:'number',unit:'CNY'}]}],collections:[{id:'products',label:'Products',concept:'product',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Known products.'},records:[0,5000,7000,null].map((price,i)=>({id:'p'+i,label:'Product '+i,values:{name:'Product '+i,price}}))}],statements:[],relations:[],tasks:[{id:'find',purpose:'Find products by budget',verb:'lookup',subject:'products',fields:['name','price'],context:[],requires:[]}],assets:[],actions:[]});
test('numeric conditions are inclusive, typed and exclude unknown values',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);const ids=query=>compile(model,'find',query).records.map(r=>r.id);
  assert.deepEqual(ids({price:{lte:5000}}),['p0','p1']);assert.deepEqual(ids({price:{gte:5000}}),['p1','p2']);assert.deepEqual(ids({price:{eq:0}}),['p0']);assert.deepEqual(ids({price:{lte:-0.01}}),[]);assert.deepEqual(ids({price:{gte:5000.01}}),['p2']);
  assert.deepEqual(ids({price:'500'}),['p1'],'Existing keyword queries retain their meaning');
});
test('invalid bounds are rejected even for empty collections',()=>{
  for(const empty of [false,true]){const model=fixture();if(empty)model.collections[0].records=[];
    for(const bound of [{lte:'5000'},{lte:null},{lte:NaN},{gte:Infinity},{eq:-Infinity},{lte:5000,gte:0},{unit:'CNY'},{},{contains:5000},[],null])assert.throws(()=>compile(model,'find',{price:bound}));
    assert.throws(()=>compile(model,'find',{name:{lte:5000}}));assert.throws(()=>compile(model,'find',{price:Infinity}));
  }
});
test('numeric query meaning is preserved in obligations without mutating knowledge',()=>{
  const model=fixture(),before=structuredClone(model),query={price:{lte:5000}},plan=compile(model,'find',query),expected=obligations(plan);
  assert.deepEqual(expected.query,query);const altered=structuredClone(expected);altered.query.price={gte:5000};assert.equal(verify(expected,altered).ok,false);assert.deepEqual(model,before);
  for(const version of ['0.2','0.3','0.4']){const old=fixture();old.version=version;delete old.assets;delete old.actions;old.collections[0].order={by:'name',direction:'ascending',meaning:'Alphabetical.'};assert.throws(()=>compile(old,'find',{price:{lte:5000}}));}
});

// #1319: the rule this pins was wrong in a way no existing test could see. The reader matched a
// keyword as a bare substring, so the declared task "query 收费与适用条件 = ACH, every returned row
// mentions ACH" passed while two answered rows only said `each` -- and the case gate passed too,
// because its own check used the same substring test. These assertions fail on the old matcher.
test('a Latin keyword matches the word, not a substring of a longer word',()=>{
  const base=fixture(),records=[
    {id:'w1',label:'W1',values:{name:'0.8% ACH 直接借记',price:1}},
    {id:'w2',label:'W2',values:{name:'for each dispute you appeal',price:2}},
    {id:'w3',label:'W3',values:{name:'ACHIEVE target',price:3}},
    {id:'w4',label:'W4',values:{name:'ach (next day)',price:4}},
    {id:'w5',label:'W5',values:{name:'银行存款 5000 CNY',price:5}},
  ];
  const model={...base,collections:[{...base.collections[0],records}]};const ids=q=>compile(model,'find',q).records.map(r=>r.id);
  assert.deepEqual(ids({name:'ACH'}),['w1','w4'],'ACH is a word: `each` and `ACHIEVE` are different words that contain it');
  assert.deepEqual(ids({name:'ach'}),['w1','w4'],'matching stays case-insensitive');
  assert.deepEqual(ids({name:'500'}),['w5'],'a numeric term keeps prefix matching, which is how people search numbers');
  assert.deepEqual(ids({name:'5000'}),['w5']);
  assert.deepEqual(ids({name:'银行'}),['w5'],'a CJK term keeps substring matching: Chinese has no spaces to anchor a boundary to');
  // A phrase is not one Latin word, so it keeps the older, wider behaviour rather than silently
  // becoming a strict whole-phrase match nobody asked for.
  assert.deepEqual(ids({name:'each dispute'}),['w2']);
});

// #1367: a lookup over a reference field legitimately answers a row whose label merely contains the
// term (user decision: do not change the matcher, show why each row is there). What was missing is
// that the page never said WHICH field matched on WHICH text, so a reader could not tell a nested
// name from a wrong answer. These assertions pin the stated reason, not the match set.
test('a returned row states the field and the stored text it matched on',()=>{
  const model={version:'0.5',id:'reason',label:'Reasons',description:'Why each row is in the answer.',sources:[{id:'source',url:'https://example.org/fees',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'fees.json',scope:'Products and their fees.'}],
    concepts:[{id:'product',label:'Product',properties:[{id:'name',label:'Name',type:'text'}]},{id:'fee',label:'Fee',properties:[{id:'name',label:'Fee',type:'text'},{id:'product',label:'Product',type:'reference',collection:'products'}]}],
    collections:[{id:'products',label:'Products',concept:'product',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Products.'},records:[{id:'p1',label:'Payments',values:{name:'Payments'}},{id:'p2',label:'Managed Payments',values:{name:'Managed Payments'}}]},
      {id:'fees',label:'Fees',concept:'fee',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Fees.'},records:[{id:'f1',label:'One',values:{name:'One',product:'p1'}},{id:'f2',label:'Two',values:{name:'Two',product:'p2'}}]}],
    statements:[],relations:[],tasks:[{id:'find',purpose:'Find fees',verb:'lookup',subject:'fees',fields:['name','product'],context:[],requires:[]}],assets:[],actions:[]};
  assert.equal(validate(model).ok,true);
  const plan=compile(model,'find',{product:'Payments'});
  assert.deepEqual(plan.records.map(r=>r.id),['f1','f2'],'the lookup still answers both rows; the decision was not to narrow it');
  const reasons=obligations(plan).matchReasons;
  // The nested row says so in its own words: which field, and the label it matched on.
  assert.deepEqual(reasons.map(r=>[r.record,r.property,r.value]),[['f1','product','Payments'],['f2','product','Managed Payments']]);
  const rendered=render(plan,'reading');
  assert.ok(rendered.includes('data-match-reason data-match-property="product" data-match-value="Managed Payments"'));
  // The reader can only see labels, so the stated reason quotes the label, never the opaque id.
  // Scoped to the reason elements: the machine-evidence block legitimately carries record ids.
  const reasonMarkup=rendered.slice(rendered.indexOf('data-match-reason')).slice(0,600);
  assert.ok(reasonMarkup.includes('data-match-value="Payments"'));
  assert.ok(!/data-match-value="p[0-9]+"/.test(rendered),'the stated reason must not quote a stored reference id the page never shows');
  // A page that drops the reason, or states a different one, fails rather than passing quietly.
  const stripped=structuredClone(plan);delete stripped.matchReasons;assert.equal(verify(obligations(plan),obligations(stripped)).ok,false);
  const relabelled=structuredClone(plan);relabelled.matchReasons[1].value='Payments';assert.equal(verify(obligations(plan),obligations(relabelled)).ok,false);
  // Nothing was asked, so there is nothing to explain: an unfiltered answer states no reason.
  assert.equal(compile(model,'find',{}).matchReasons,undefined);
  // A Latin term is matched as a word (#1319), so `Pay` is not a prefix hit; `Managed` is a word of
  // the nested label and the single row it brings back says so.
  assert.equal(compile(model,'find',{product:'Pay'}).matchReasons??undefined,undefined);
  assert.deepEqual(compile(model,'find',{product:'Managed'}).matchReasons.map(r=>[r.record,r.value]),[['f2','Managed Payments']]);
});
