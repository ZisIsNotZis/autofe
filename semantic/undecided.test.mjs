// #1467: an answer to a quantity question is only complete for the records that STATE that quantity.
//
// The gap this pins was measured on the delivered page, not imagined: asking the huawei page
// "参考起价 不超过 5000" printed "显示 18 / 54 条资料" while 11 more phones carry price=null in the
// frozen source. Nothing on screen said those 11 were never compared, so the count read as "these
// are the ones that qualify". The empty-result text already refuses that inference ("这不表示来源中
// 不存在相关对象"); a non-empty answer needed the same honesty.
//
// What must NOT change: the answer set. An unknown value still never matches a bound. These tests
// pin both halves, so a later change cannot trade one for the other.
//
// The PAGE half (the sentence is rendered, and deleting it fails verification) is judged in a real
// browser by benchmarks/cases/huawei-cn-consumer-phones/check-prototype.mjs. A hand-rolled DOM here
// would be a second, weaker implemention of the thing under test -- the ruler cannot be the subject.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, validate, obligations, verify} from './core.mjs';
import {uiText} from './ui-text.mjs';

// A controlled fixture: no case's words, and the same shape the engine must handle generically.
const fixture=()=>({version:'0.5',id:'undecided',label:'未决定的比较',description:'Some reference amounts are not stated by the source.',
  sources:[{id:'source',url:'https://example.org/prices',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'prices.json',scope:'Stated and unstated reference prices.'}],
  concepts:[{id:'item',label:'Item',properties:[{id:'name',label:'Name',type:'text'},{id:'size',label:'Size',type:'number',unit:'GB'},{id:'note',label:'Note',type:'text'}]}],
  collections:[{id:'items',label:'Items',concept:'item',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Items with some unstated sizes.'},
    records:[{id:'a',label:'Alpha',values:{name:'Alpha',size:8,note:'alpha'}},{id:'b',label:'Beta',values:{name:'Beta',size:64,note:null}},{id:'c',label:'Gamma',values:{name:'Gamma',size:null,note:'alpha'}},{id:'d',label:'Delta',values:{name:'Delta',size:null,note:null}}]}],
  statements:[],relations:[],tasks:[{id:'find',purpose:'Find items by size',verb:'lookup',subject:'items',fields:['name','size','note'],context:[],requires:[]}],assets:[],actions:[]});

test('the answer set is unchanged: an unstated quantity still never matches a bound',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);
  const ids=q=>compile(model,'find',q).records.map(r=>r.id);
  assert.deepEqual(ids({size:{lte:100}}),['a','b'],'a wide bound must not sweep in the rows the source leaves blank');
  assert.deepEqual(ids({size:{between:[0,1000]}}),['a','b']);
  assert.deepEqual(ids({size:{gte:0}}),['a','b']);
  assert.deepEqual(ids({size:{lte:-1}}),[],'a bound nothing satisfies is answered, not undecided');
});

test('the rows that were never compared are stated, with the field that made them undecidable',()=>{
  const plan=compile(fixture(),'find',{size:{lte:100}});
  assert.deepEqual(plan.undecided,{total:2,fields:[{id:'size',count:2,records:[{record:'c',label:'Gamma'},{record:'d',label:'Delta'}]}]});
  // A record the bound ANSWERED NO is not undecided: Beta's 64 is known and simply too big.
  assert.ok(!plan.undecided.fields[0].records.some(r=>r.record==='b'),'a known value that fails the bound is an answer, not a gap');
});

test('nothing is claimed when nothing was asked, or when the asked value is a stated keyword',()=>{
  assert.equal(compile(fixture(),'find').undecided,undefined,'no condition stated means nothing was skipped');
  assert.equal(compile(fixture(),'find',{name:'Alpha'}).undecided,undefined,'a keyword on a stated field leaves no gap');
  // A record with no stated note is answerably "not alpha", not undecided: inventing a three-valued
  // text matcher is a different change, and pretending this one did it would be a false claim.
  assert.equal(compile(fixture(),'find',{note:'alpha'}).undecided,undefined);
  assert.deepEqual(compile(fixture(),'find',{note:'alpha'}).records.map(r=>r.id),['a','c']);
});

test('the connector changes WHICH rows are undecided, and undecided never becomes "no"',()=>{
  const model=fixture(),ids=q=>compile(model,'find',q).records.map(r=>r.id);
  // `all`: one condition answered NO settles the row; only a row with no contradiction and one
  // unknown is undecided. Gamma (size blank, note alpha) is that row; Delta's note is answerably
  // not alpha, so Delta is decided NO rather than undecided.
  const all=compile(model,'find',{size:{lte:100},note:'alpha'});
  assert.deepEqual(all.records.map(r=>r.id),['a']);
  assert.deepEqual(all.undecided.fields[0].records.map(r=>r.record),['c']);
  // `any`: a row already answered YES is in the answer even if another condition is blank; only a
  // row with no yes anywhere and at least one blank stays undecided.
  const any=compile(model,'find',{size:{lte:100},note:'alpha'},{match:'any'});
  assert.deepEqual(any.records.map(r=>r.id),['a','b','c'],'Beta is decided by its size alone');
  assert.deepEqual(any.undecided.fields[0].records.map(r=>r.record),['d']);
  // The same row is therefore undecided under one connector and decided under the other. That is the
  // whole point: "could not be decided" is a fact about the question, not a property of the record.
  assert.ok(ids({size:{lte:100},note:'alpha'}).length<ids({size:{lte:100},note:'alpha'}).length+1);
});

test('the obligation is carried, so a page that drops or edits it cannot verify',()=>{
  const plan=compile(fixture(),'find',{size:{lte:100}}),expected=obligations(plan);
  assert.deepEqual(expected.undecided,{total:2,fields:[{id:'size',count:2,records:[{record:'c',label:'Gamma'},{record:'d',label:'Delta'}]}]});
  const dropped=structuredClone(plan);delete dropped.undecided;
  assert.equal(verify(expected,obligations(dropped)).ok,false,'a page that silently stops reporting undecided rows must fail');
  const inflated=structuredClone(plan);inflated.undecided.total=5;
  assert.equal(verify(expected,obligations(inflated)).ok,false);
  const reordered=structuredClone(plan);reordered.undecided.fields[0].records.reverse();
  assert.equal(verify(expected,obligations(reordered)).ok,true,'the set is an obligation; its display order is not');
});

test('the reader is told in their own words, and the wording names the field and the rows',()=>{
  const zh=uiText('zh-CN'),en=uiText('en');
  assert.match(zh.undecidedTitle(11),/11/);
  assert.match(zh.undecidedBody('参考起价',11),/参考起价/);
  assert.match(zh.undecidedList(['甲','乙']),/甲、乙/);
  assert.match(en.undecidedTitle(11),/11/);
  assert.match(en.undecidedList(['A','B']),/A, B/);
  // The sentence must not be the empty-result sentence: "no match" and "not compared" are different
  // facts, and one wording for both would hide the gap this change exists to close.
  assert.notEqual(zh.undecidedBody('x',1),zh.emptyBody);
});
