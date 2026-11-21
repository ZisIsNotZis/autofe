import test from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgementKey,canAcknowledge,readAttention,writeAttention,visibleRelations} from './attention.mjs';
const declined={id:'decision-one',kind:'decision',subject:{collection:'records',record:'one',label:'一号'},recipient:{id:'a',label:'甲'},outcome:'declined',reason:'当前不能受理',decidedAt:'2026-11-12T07:00:00Z',description:'已说明原因'};
const model={actor:{id:'a'},knowledge:{id:'example'},revision:9,relationships:[declined,{id:'work',kind:'responsibility',owner:{id:'a'}}]};
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
test('acknowledgement removes only my read declined result; facts and revision stay unchanged',()=>{
  const before=JSON.stringify(model),set=new Set([acknowledgementKey(declined)]);assert.deepEqual(visibleRelations(model,set).map(r=>r.id),['work']);assert.equal(JSON.stringify(model),before);
  assert.equal(canAcknowledge(model,{...declined,recipient:{id:'b'}}),false);assert.equal(canAcknowledge(model,{...declined,outcome:'accepted'}),false);
});
test('changed reason or decision time becomes visible even if the same relationship ID is reused',()=>{
  const set=new Set([acknowledgementKey(declined)]);for(const patch of [{reason:'新的处理意见'},{decidedAt:'2026-11-13T07:00:00Z'}])assert.equal(visibleRelations({...model,relationships:[{...declined,...patch}]},set).length,1);
});
test('personal preference survives reload and is isolated by business and actor',()=>{
  const store=storage(),set=new Set([acknowledgementKey(declined)]);writeAttention(model,set,store);assert.deepEqual(readAttention(model,store),set);
  assert.equal(readAttention({...model,actor:{id:'b'}},store).size,0);assert.equal(readAttention({...model,knowledge:{id:'another'}},store).size,0);
  writeAttention(model,new Set(),store);assert.equal(readAttention(model,store).size,0);
});
test('corrupt or unavailable preference storage does not prevent loading the business',()=>{
  assert.equal(readAttention(model,{getItem:()=>'{bad'}).size,0);assert.equal(readAttention(model,{getItem:()=>{throw Error('blocked');}}).size,0);
});
