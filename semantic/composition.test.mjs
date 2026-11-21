// #1489: a `qualifies` relation between two COLLECTIONS is a fact the reader needs both halves of.
//
// Measured before this was written, on the stripe delivery page (210296 bytes, sha16 710abb2e064b6e40):
// the reader asked "international card + needs conversion, either condition" and got "2 / 3" with
// `1.5%` and `1%`, while `2.9%`, `US$0.30` and "每笔成功的国内银行卡交易" appeared nowhere on that
// screen -- although both tasks that were ABOUT the base rate printed them. The engine walked
// `to -> from` in contentScope and only ever returned `statements`, so a qualified COLLECTION could
// never reach an answer.
//
// What must NOT change: the answer set (`records`) and any model whose `qualifies` points at a
// statement. Both are pinned below, because the tempting shortcut -- merging the composed records
// into the answer -- would silently widen every "N / M" count on the page.
//
// The PAGE half (the section is rendered, and deleting or raising it fails verification) is judged in
// a real browser by benchmarks/cases/stripe-com-pricing/check-prototype.mjs. A hand-rolled DOM here
// would be a second, weaker implementation of the thing under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, validate, obligations, verify} from './core.mjs';
import {uiText} from './ui-text.mjs';

// A controlled fixture: no case's words, same shape the engine must handle generically.
// `surcharges` (the task subject) is qualified by `base` -- both are collections.
const fixture=()=>({version:'0.5',id:'composition',label:'附加费用',description:'Two kinds of fee, one of which is charged on top of the other.',
  sources:[{id:'source',url:'https://example.org/fees',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'fees.json',scope:'Published fee table.'}],
  concepts:[
    {id:'base',label:'基础费率',properties:[{id:'basis',label:'计费基数',type:'text'},{id:'percent',label:'比例费率',type:'number',unit:'%'}]},
    {id:'surcharge',label:'附加费',properties:[{id:'condition',label:'适用条件',type:'text'},{id:'percent',label:'附加费率',type:'number',unit:'%'},{id:'applies',label:'适用于国际卡',type:'boolean'}]},
    {id:'note',label:'说明',properties:[{id:'text',label:'说明',type:'text'}]}],
  collections:[
    {id:'base-rates',label:'基础费率',concept:'base',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Stated base rates.'},
      records:[{id:'domestic',label:'每笔成功的国内银行卡交易',values:{basis:'每笔成功的国内银行卡交易',percent:2.9}}]},
    {id:'surcharges',label:'可能加收的费用',concept:'surcharge',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Stated conditional surcharges.'},
      records:[{id:'intl',label:'适用于国际银行卡',values:{condition:'适用于国际银行卡',percent:1.5,applies:true}},
               {id:'fx',label:'如果需要货币兑换',values:{condition:'如果需要货币兑换',percent:1,applies:false}}]}],
  statements:[{id:'scope',label:'适用范围',text:'报价以本次来源快照为准。',source:'source'}],
  relations:[{id:'surcharges-on-base',type:'qualifies',from:'surcharges',to:'base-rates'},
             {id:'scope-qualifies-surcharges',type:'qualifies',from:'scope',to:'surcharges'}],
  // One fact-query task: asking about `base-rates` as a second task would put two collections in one
  // task's scope, which validate() refuses. The reverse direction is measured in its own test below.
  tasks:[{id:'which',purpose:'我的交易会被加收哪些费用',verb:'lookup',subject:'surcharges',fields:['condition','percent','applies'],context:[],requires:[]}],
  assets:[],actions:[]});

test('a collection-to-collection qualification brings the qualifying records into the answer',()=>{
  const model=fixture();assert.equal(validate(model).ok,true);
  const plan=compile(model,'which');
  assert.equal(plan.composition.length,1,'the base rate must travel with the surcharges');
  const composed=plan.composition[0];
  assert.equal(composed.collection.id,'base-rates');
  assert.equal(composed.relation.id,'surcharges-on-base');
  assert.deepEqual(composed.records.map(r=>r.id),['domestic']);
  // The figure the reader needs is the qualified record's OWN value, not a borrowed one.
  assert.equal(composed.records[0].values.percent,2.9);
  assert.equal(composed.records[0].values.basis,'每笔成功的国内银行卡交易');
});

test('the answer set is untouched: composing never adds rows to records / the count',()=>{
  const model=fixture(),plan=compile(model,'which');
  assert.deepEqual(plan.records.map(r=>r.id),['fx','intl'],'the answer is still exactly the subject collection rows');
  assert.equal(plan.collection.total,2);
  // A query narrows the answer as before, and the composed qualification does not change with it:
  // the base rate applies whatever subset of surcharges the reader's conditions select.
  const narrowed=compile(model,'which',{condition:'适用于国际银行卡'});
  assert.deepEqual(narrowed.records.map(r=>r.id),['intl']);
  assert.deepEqual(narrowed.composition[0].records.map(r=>r.id),['domestic']);
});

test('a statement endpoint composes nothing: those models compile as before',()=>{
  const model=fixture(),plan=compile(model,'which');
  // `scope-qualifies-surcharges` points at a statement, so it must not appear as a composition ...
  assert.ok(!plan.composition.some(c=>c.relation.id==='scope-qualifies-surcharges'));
  // ... and the statement still travels the way it always did.
  assert.deepEqual(plan.statements.map(s=>s.id),['scope']);
  assert.deepEqual(plan.composition.map(c=>c.collection.id),['base-rates'],'only from -> to composes');
  // The reverse direction is not "not implemented" -- it is refused by the engine's existing rule
  // that a fact query has ONE collection subject. Measured here rather than assumed, because
  // "the arrow is symmetric" is exactly the kind of claim that reads plausible and is not true.
  const mirrored=structuredClone(model);
  mirrored.tasks.push({id:'bases',purpose:'基础费率是多少',verb:'lookup',subject:'base-rates',fields:['basis','percent'],context:[],requires:[]});
  const refusal=validate(mirrored);
  assert.equal(refusal.ok,false,'a task on the qualified collection must not silently gain the qualifier');
  assert.ok(refusal.errors.some(e=>/one collection subject/.test(e.message)),'the refusal is the existing single-subject rule: '+JSON.stringify(refusal.errors));
});

test('the composition wording says which situation the reader is in and never implies a total',()=>{
  const plan=compile(fixture(),'which');
  for(const language of ['zh-CN','en']){
    const t=uiText(language),label='base-rates-label',subject='surcharges-label';
    const none=t.compositionTitle(label,0),some=t.compositionTitle(label,2);
    // #1500: an empty answer beside a heading that reads "these apply" states a conclusion the page
    // has not earned. The two situations must not share one sentence.
    assert.notEqual(none,some,'the zero-row and the matched heading must say different things');
    assert.ok(!/(同时适用|Also applies)/.test(none),'the zero-row heading must not claim the composed records apply');
    assert.ok(some.includes(label)&&none.includes(label),'both headings still name the composed collection by its own label');
    // ... and neither may read as a computed total. The source states no combined rate, so a page
    // that says "your rate is N%" would be inventing one; the wording must say it does not add up.
    for(const text of [t.compositionNote(subject,label,0),t.compositionNote(subject,label,2)]){
      // The note relates the two parts; it must not print a figure of its own. A percentage here would
      // be a computed rate, and the frozen source states none -- that is the invention E3 forbids.
      assert.ok(!/\d+(\.\d+)?\s*%/.test(text),'the note must not state a percentage of its own: '+text);
      assert.ok(/来源|source/i.test(text),'the note must attribute what the source states, apart from what the page relates: '+text);
    }
    assert.notEqual(t.compositionNote(subject,label,0),t.compositionNote(subject,label,2),'the explanation of an empty answer is not the explanation of a non-empty one');
  }
  assert.ok(plan.composition.length,'the fixture really does compose, so this is not a vacuous reading');
});

// #1509: where the base rate sits in the SOURCE cannot depend on how many rows the reader's conditions
// matched. The zero-row branch once said "来源另单列" while the matched branch said the surcharges are
// attached after the base rate -- the same frozen paragraph described two different ways, so a reader
// in the empty case would think the base rate was separately quotable. One phrase for both branches,
// and no branch may describe the source's layout as a consequence of the match count.
test('both branches describe where the source puts the base rate the same way',()=>{
  const plan=compile(fixture(),'which');assert.ok(plan.composition.length);
  for(const language of ['zh-CN','en']){
    const t=uiText(language),label='base-rates-label',subject='surcharges-label',position=t.compositionPosition;
    assert.ok(position&&position.length,'the shared position phrase exists');
    const branches=[
      {name:'zero-row',text:t.compositionTitle(label,0)+' '+t.compositionNote(subject,label,0)},
      {name:'matched',text:t.compositionTitle(label,2)+' '+t.compositionNote(subject,label,2)}];
    for(const branch of branches){
      assert.ok(branch.text.includes(position),branch.name+' branch must state where the source puts the base rate, using the shared phrase: '+branch.text);
      // The regression that was actually caught in review: describing the source's layout as
      // "somewhere else" in one branch. That is a claim about the source made from a match result.
      assert.ok(!/(另一处|另单列|单独列出|separately|a separate place|elsewhere)/i.test(branch.text),branch.name+' branch must not claim the source lists the base rate elsewhere: '+branch.text);
    }
    // Both branches use the same phrase, so they cannot contradict each other about the layout.
    assert.ok(branches.every(b=>b.text.includes(position)),'both branches use the one position phrase');
  }
});

test('the composition is an obligation: dropping it, renaming it or re-pricing it fails verification',()=>{
  const model=fixture(),plan=compile(model,'which'),expected=obligations(plan);
  assert.equal(expected.composition.length,1);
  assert.equal(verify(expected,obligations(structuredClone(plan))).ok,true);
  const dropped=structuredClone(plan);delete dropped.composition;
  assert.equal(verify(expected,obligations(dropped)).ok,false,'a page that silently stops showing the base rate must fail');
  const renamed=structuredClone(plan);renamed.composition[0].collection.label='其他费率';
  assert.equal(verify(expected,obligations(renamed)).ok,false,'the composed collection keeps its own label');
  // The failure that matters most: the source says 2.9%, the page says 3.1%. Same shape, same ids,
  // same count -- only the figure moved. If this passed, the check would be about rendering, not facts.
  const repriced=structuredClone(plan);repriced.composition[0].records[0].values.percent=3.1;
  assert.equal(verify(expected,obligations(repriced)).ok,false,'the composed figure is the source figure');
  const widened=structuredClone(plan);widened.composition[0].records.push({id:'extra',label:'多出来的一条',values:{basis:'多出来的一条',percent:0}});
  assert.equal(verify(expected,obligations(widened)).ok,false,'an invented composed record must fail');
  // A model with no such relation must not grow an empty obligation -- otherwise every page would
  // carry a section it has nothing to say in.
  const plain=structuredClone(model);plain.relations=plain.relations.filter(r=>r.type!=='qualifies');
  assert.equal(validate(plain).ok,true);
  assert.equal(obligations(compile(plain,'which')).composition,undefined,'no relation, no obligation');
});
