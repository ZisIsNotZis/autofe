import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,validate,obligations,verify} from './core.mjs';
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
