import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url)),assets=JSON.parse(await fs.readFile(new URL('./artifacts.json',import.meta.url),'utf8')),transcriptions=JSON.parse(await fs.readFile(new URL('./transcriptions.json',import.meta.url),'utf8'));
// The case's declared business face (declared-tasks.json) and the evidence produced by driving its
// own reader controls. Before this file did that, websitePassed was false because there was no face
// at all -- an unjudgeable case, not a failing one. accept-parameter-lookup.mjs judges the same two
// tasks independently (expected sets re-derived from transcriptions.json, not from this gate).
const declaredTasks=JSON.parse(await fs.readFile(new URL('./declared-tasks.json',import.meta.url),'utf8')),taskEvidence={};
// The expected ids come from the transcription file, not from model.json: the gate judges the page,
// and deriving its expectations from the artifact the page was built from would be circular.
await checkReaderCase({directory,script:import.meta.url,declaredTasks,declaredTasksBytes:await fs.readFile(new URL('./declared-tasks.json',import.meta.url)),taskEvidence,scenes:[{id:'prototype',task:'understand-adaptation'},{id:'parameter-lookup',task:'find-image-parameter',query:{name:'darksrcset'}}],inspect:async({browser,model,check})=>{
  const {evaluate}=browser;assert.equal(model.version,'0.5');assert.equal(model.assets.length,4);assert.ok(model.sources[0].scope.includes('2025-09-09'));const actual=await evaluate('[...document.querySelectorAll("[data-asset]")].map(e=>({id:e.dataset.asset,uri:e.dataset.artifactUri,owner:e.closest("[data-semantic-owner]").dataset.semanticOwnerId,alt:e.querySelector("img").alt}))');
  for(const asset of assets){const displayed=actual.find(a=>a.id===asset.id);assert.equal(displayed?.uri,asset.uri);assert.equal(displayed.owner,asset.method.includes('反色')?'invert-method':'replacement-method');assert.ok(displayed.alt);}check('all four original images retain content identity, actual method ownership and a useful text description');
  await evaluate('globalThis.picture=document.querySelector("[data-asset=method-1-image-1]");globalThis.pictureParent=picture.parentElement;document.querySelector("#story-node-replacement-method").append(picture)');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('pictureParent.append(picture)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('moving the syntax image to the other method is rejected');
  const sourceOracle=JSON.parse(await fs.readFile(new URL('./source-oracle.json',import.meta.url),'utf8'));
  const introLabels=['VLOOK™','Typora','Markdown','MIT License','OSCHINA 开源中国'];
  const expectedIntro=sourceOracle.links.filter(link=>introLabels.includes(link.label)).map(link=>[link.label,link.target]);
  assert.equal(expectedIntro.length,introLabels.length);
  const renderedIntro=await evaluate('(()=>{const context=document.querySelector("[data-story-evidence=learning-references]");context.querySelector("details.story-data-details").open=true;return [...context.querySelectorAll("[data-handoff^=intro-reference-] a")].map(a=>[a.querySelector("[data-handoff-label]").textContent,a.href])})()');
  assert.deepEqual(renderedIntro.map(pair=>JSON.stringify(pair)).sort(),expectedIntro.map(pair=>JSON.stringify(pair)).sort());
  assert.equal(await evaluate('autoFEReader.verify().ok'),true);
  check('all five introductory source links remain attached to their labels in reachable references');
  await browser.click('[data-reader-task=find-image-parameter]');const examples=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,example:r.querySelector("[data-property=example]").textContent,method:r.querySelector("[data-reference-label]").textContent}))');for(const parameter of transcriptions.parameters){const row=examples.find(r=>r.id===parameter.id);assert.equal(row?.example,parameter.example);assert.equal(row.method,parameter.method==='inversion'?'反色':'替换');}check('visually transcribed literal markers remain exact and attached to the right adaptation method');
  await evaluate('globalThis.first=document.querySelector("[data-record=invert-parameter] [data-property=example]");globalThis.second=document.querySelector("[data-record=replacement-parameter] [data-property=example]");globalThis.original=[first.textContent,second.textContent];first.textContent=original[1];second.textContent=original[0]');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.click('[data-reader-task=find-image-parameter]');check('swapping syntax examples fails despite retaining all the same strings');
  await browser.fill('[name=reader-query-value]','darksrcset');assert.equal(await evaluate('autoFEReader.plan.records.length'),1);assert.equal(await evaluate('autoFEReader.plan.records[0].id'),'resolution-parameter');assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('document.querySelector("[data-reference-label]").textContent'),'替换');check('a reader can find the optional high-resolution marker through the actual lookup task');
  // Declared task 1: the parameters of one adaptation method, rendered as that method's reference.
  const pickField=async label=>evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()===' + JSON.stringify(label) + ');if(!o)throw Error("no query field " + ' + JSON.stringify(label) + ');s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.textContent.trim()})()');
  const rowsNow=async()=>evaluate('({query:autoFEReader.plan.query,rows:[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,name:(r.querySelector("[data-property=name]")??{}).textContent?.trim()??null,example:(r.querySelector("[data-property=example]")??{}).textContent?.trim()??null,method:(r.querySelector("[data-property=method] [data-reference-label]")??{}).textContent?.trim()??null}))})');
  const expectedOf=(pick)=>transcriptions.parameters.filter(pick).map(p=>p.id).sort();
  try{
    await browser.click('[data-reader-task=find-image-parameter]');
    const field=await pickField('适配方式');await browser.fill('[name=reader-query-value]','替换');
    const reading=await rowsNow(),expected=expectedOf(p=>p.method==='replacement'),got=reading.rows.map(r=>r.id).sort(),examples=reading.rows.every(r=>transcriptions.parameters.find(p=>p.id===r.id)?.example===r.example);
    const ok=JSON.stringify(got)===JSON.stringify(expected)&&reading.rows.every(r=>r.method==='替换')&&examples;
    taskEvidence['find-parameter-by-adaptation-method']={status:ok?'passed':'failed',evidence:{field,returned:got,expected,allRenderedAsTerm:reading.rows.every(r=>r.method==='替换'),examplesMatchTranscription:examples}};
  }catch(error){taskEvidence['find-parameter-by-adaptation-method']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
  try{
    const field=await pickField('参数');await browser.fill('[name=reader-query-value]','darksrc');
    const reading=await rowsNow(),expected=expectedOf(p=>p.name==='darksrc'),got=reading.rows.map(r=>r.id).sort();
    const ok=JSON.stringify(got)===JSON.stringify(expected)&&reading.rows.every(r=>r.name==='darksrc');
    taskEvidence['find-parameter-by-name']={status:ok?'passed':'failed',evidence:{field,returned:got,expected,names:reading.rows.map(r=>r.name)}};
  }catch(error){taskEvidence['find-parameter-by-name']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
  // Declared task 3 (#1450): ONE field, TWO stated values. The article invites this sentence -- a post
  // with a black-and-white image and a colour image needs each situation's parameter -- and #1428's
  // connector cannot express it, because it composes different FIELDS while this is one field with two
  // values. Independently judged by accept-multi-value.mjs from transcriptions.json alone.
  try{
    await browser.click('[data-reader-task=find-image-parameter]');
    const field=await pickField('适配方式');
    await browser.fill('[name=reader-query-value]','替换');
    const addValue=await evaluate('Boolean(document.querySelector("[data-reader-query-row] [data-reader-add-value]"))');
    if(!addValue)throw Error('the page offers no way to state a second value of the same field');
    await evaluate('document.querySelector("[data-reader-query-row] [data-reader-add-value]").click()');
    await browser.fill('[data-reader-extra-value]','反色');
    const reading=await rowsNow(),expected=expectedOf(()=>true);
    const got=reading.rows.map(r=>r.id).sort();
    // The sentence must stay ONE condition: if it had to be spelled as two rows, it would not be the
    // statement the reader made, and the control de-duplicates fields precisely to prevent that.
    const oneRow=await evaluate('document.querySelectorAll("[data-reader-query-row]").length');
    const reasons=await evaluate('[...document.querySelectorAll("[data-record] [data-match-reason]")].map(el=>({record:el.closest("[data-record]").dataset.record,value:el.dataset.matchValue}))');
    const eachRowSaysWhy=reading.rows.every(r=>{const own=transcriptions.parameters.find(p=>p.id===r.id);const said=reasons.filter(x=>x.record===r.id).map(x=>x.value);return said.includes(own.method)||said.includes(own.method==='inversion'?'反色':'替换');});
    const ok=JSON.stringify(got)===JSON.stringify(expected)&&oneRow===1&&eachRowSaysWhy&&reading.rows.every(r=>r.method==='反色'||r.method==='替换');
    taskEvidence['find-parameters-for-either-method']={status:ok?'passed':'failed',evidence:{field,returned:got,expected,conditionRows:oneRow,eachRowSaysWhichValue:eachRowSaysWhy,methods:reading.rows.map(r=>r.method)}};
  }catch(error){taskEvidence['find-parameters-for-either-method']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
  // Declared task 4 (#1789): discovery as an ACT, not a node count. The earlier claim that a reader
  // with no prior knowledge could see the source's wordings rested on two <option> nodes in a datalist
  // whose native popup was never shown; the supervisor showed that is not evidence of anything.
  // Judged here as: a collapsed control that names the field, a real click that opens it, chips that
  // are actually visible once open, a press that becomes the condition and answers that value's rows,
  // and the same answer as typing the word. accept-attire-discovery.mjs judges the same steps alone.
  try{
    await browser.click('[data-reader-task=find-method-for-image]');
    const list='[data-reader-value-list]';
    await browser.fill('[name=reader-query-field]','imageKind');
    const collapsed=await evaluate(`(()=>{const d=document.querySelector('${list}'),s=d&&d.querySelector('summary');return {present:Boolean(d),hidden:d?.hidden??null,open:d?.open??null,summary:(s?.textContent??'').trim(),chipsVisible:d?[...d.querySelectorAll('[data-reader-query-value-choice]')].some(c=>c.getBoundingClientRect().height>0):null}})()`);
    if(!collapsed.present||collapsed.hidden)throw Error('the page offers no value list for this field');
    if(collapsed.open)throw Error('the list starts opened, so the reader is not the one who opens it');
    if(!collapsed.summary)throw Error('the collapsed control has no wording a reader could act on');
    if(collapsed.chipsVisible)throw Error('the values are visible before the reader opens anything');
    await browser.click(`${list} > summary`);
    const opened=await evaluate(`(()=>{const d=document.querySelector('${list}'),chips=[...d.querySelectorAll('[data-reader-query-value-choice]')];return {open:d.open,values:chips.map(c=>c.dataset.readerQueryValueChoice),visible:chips.map(c=>c.getBoundingClientRect().height>0),note:(d.querySelector('[data-reader-value-list-note]')?.textContent??'').trim()}})()`);
    if(!opened.open||!opened.values.length||!opened.visible.every(Boolean)||!opened.note)throw Error('opening the list did not put the source wordings on screen');
    const chosen=opened.values[0];
    await browser.click(`${list} [data-reader-query-value-choice="${chosen}"]`);
    const byButton=await evaluate('(()=>({query:autoFEReader.plan.query,rows:[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record).sort(),verify:autoFEReader.verify().ok}))()');
    if(JSON.stringify(byButton.query)!==JSON.stringify({imageKind:chosen}))throw Error('pressing the value did not become the condition');
    if(!byButton.rows.length||!byButton.verify)throw Error('the chosen value answers nothing or the page does not verify');
    await browser.click('[data-reader-clear-query]');await browser.fill('[name=reader-query-value]',chosen);
    const byTyping=await evaluate('(()=>({query:autoFEReader.plan.query,rows:[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record).sort()}))()');
    const same=JSON.stringify(byButton.query)===JSON.stringify(byTyping.query)&&JSON.stringify(byButton.rows)===JSON.stringify(byTyping.rows);
    const ok=same&&byButton.verify;
    taskEvidence['discover-the-source-wordings-without-guessing']={status:ok?'passed':'failed',evidence:{fieldNamed:collapsed.summary,startedCollapsed:collapsed.open===false,values:opened.values,visibleWhenOpen:opened.visible,chosen,queryAfterPressing:byButton.query,rowsAfterPressing:byButton.rows,verifyAfterPressing:byButton.verify,sameAsTyping:same}};
  }catch(error){taskEvidence['discover-the-source-wordings-without-guessing']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,200)}};}
  const found=new Set();for(const task of model.tasks){await browser.click('[data-reader-task='+JSON.stringify(task.id)+']');for(const href of await evaluate('[...document.querySelectorAll("[data-handoff-purpose]")].map(a=>a.href)'))found.add(href);}assert.deepEqual([...found].sort(),[...new Set(model.actions.map(a=>a.target))].sort());assert.ok(model.actions.every(a=>a.effect.kind==='handoff'));check('reference and platform continuations are reachable without claiming installation, posting or payment completion');
}});
