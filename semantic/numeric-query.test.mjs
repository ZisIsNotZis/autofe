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
