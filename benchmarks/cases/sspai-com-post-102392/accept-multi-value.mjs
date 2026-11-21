// Business-task acceptance for sspai-com-post-102392: SEVERAL values of ONE field, judged
// independently of the implementation it judges.
//
//   node benchmarks/cases/sspai-com-post-102392/accept-multi-value.mjs
//   node ... --page <prototype.html>    # judge another built page through the same control
//   node ... --red-arm-first-only       # re-bake a still-legal page whose engine answers only the
//                                       # FIRST stated value, then judge THAT page (must exit 1)
//
// Declared intent (declared-tasks.json), verbatim:
//   find-parameters-for-either-method: "query field 适配方式 states BOTH 替换 and 反色 as one condition
//     -> exactly the parameters belonging to either method, each returned row saying which of the two
//     stated values brought it in"
//
// The article itself invites this sentence: a post with a black-and-white image AND a colour image
// needs the parameter from each situation, so the answer necessarily spans two records.
//
// The expected set is re-derived from the frozen files a third party can read -- transcriptions.json
// (a human inspected each source image) and artifacts.json (content identity of those images) -- by
// STRUCTURE. No record id, no parameter name and no example string is written into this file, and
// nothing under semantic/ is imported.
//
// Exit 0 = the sentence holds. Exit 1 = it does not, and the failures name the rows.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory=path.dirname(fileURLToPath(import.meta.url));
const benchmark=path.resolve(directory,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const METHOD_LABEL={inversion:'反色',replacement:'替换'};
const STATED_KEYS=['inversion','replacement'];      // the two situations the sentence states
const TASK='find-image-parameter';
const ARG_PAGE=process.argv.includes('--page')?process.argv[process.argv.indexOf('--page')+1]:null;
const RED_ARM=process.argv.includes('--red-arm-first-only');

const transcriptions=JSON.parse(await fs.readFile(path.join(directory,'transcriptions.json'),'utf8'));
const artifacts=JSON.parse(await fs.readFile(path.join(directory,'artifacts.json'),'utf8'));
const parameters=transcriptions.parameters;
if(!Array.isArray(parameters)||!parameters.length)throw Error('transcriptions.json carries no parameters, so the sentence cannot be judged');
for(const parameter of parameters){
  const asset=artifacts.find(a=>a.id===parameter.sourceAsset);
  // An expectation is only usable if the transcription rests on an image a human looked at.
  if(!asset)throw Error(`transcription ${parameter.id} cites ${parameter.sourceAsset}, which artifacts.json does not list`);
  if(asset.visualInspection!=='inspected')throw Error(`transcription ${parameter.id} rests on ${asset.id}, which is not marked visually inspected`);
  if(asset.uri!==parameter.sourceURI)throw Error(`transcription ${parameter.id} and artifact ${asset.id} disagree on the image identity`);
  if(!METHOD_LABEL[parameter.method])throw Error(`transcription ${parameter.id} has an unknown method ${parameter.method}`);
}
// Expected: every parameter whose method is one of the two stated situations. Derived, not listed.
const expected=parameters.filter(p=>STATED_KEYS.includes(p.method)).map(p=>p.id).sort();
const expectedByMethod=Object.fromEntries(STATED_KEYS.map(k=>[k,parameters.filter(p=>p.method===k).map(p=>p.id).sort()]));
// The sentence is only worth judging if the two situations are genuinely different records AND at
// least one of them is not a single row -- otherwise it would collapse into a plain single-value query.
if(!STATED_KEYS.every(k=>expectedByMethod[k].length>0))throw Error('the frozen transcriptions no longer contain a parameter for one of the two stated situations, so the sentence cannot be judged');
const overlap=expectedByMethod.inversion.filter(id=>expectedByMethod.replacement.includes(id));
if(overlap.length)throw Error('the two stated situations share parameters, so "either" would not be a cross-record sentence');

let page=ARG_PAGE?await fs.readFile(path.resolve(ARG_PAGE)):await fs.readFile(path.join(directory,'prototype.html'));
if(RED_ARM){
  // Red arm: the page stays legal and self-consistent; only the ENGINE is degraded so that a list of
  // stated values answers its first item alone. The failure below must then be the answer being
  // wrong, not the page being broken.
  const {buildReaderDocument}=await import('../../../semantic/build-reader.mjs');
  const model=JSON.parse(await fs.readFile(path.join(directory,'model.json'),'utf8'));
  const original=await fs.readFile(path.resolve(benchmark,'../semantic/core.mjs'));
  // The stated field here is a REFERENCE field, so it is answered by the keyword branch. Degrading the
  // numeric branch instead would leave this judgement untouched and the "red arm" would be theatre.
  const needle="if(['text','reference'].includes(f.type))return v.some(item=>matchedText(model,f,value,item)!==null);";
  const text=original.toString('utf8');
  if(!text.includes(needle))throw Error('red arm target not found -- refusing to guess');
  try{
    await fs.writeFile(path.resolve(benchmark,'../semantic/core.mjs'),text.replace(needle,"if(['text','reference'].includes(f.type))return matchedText(model,f,value,v[0])!==null;"));
    page=Buffer.from(buildReaderDocument(model,{appearance:{scheme:'light'},artifactsDirectory:path.join(benchmark,'artifacts')}));
  }finally{
    await fs.writeFile(path.resolve(benchmark,'../semantic/core.mjs'),original);
  }
}

let browser,host,temporary;
let observed=null,unreachable=null;
try{
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-multivalue-'));
  await fs.writeFile(path.join(temporary,'lab.html'),page);
  await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(page)}}));
  host=await createArtifactHost({bundleRoot:temporary});
  browser=await launchBrowser();
  const {send,evaluate,wait}=browser;
  await send('Page.navigate',{url:host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  await evaluate(`(()=>{const b=[...document.querySelectorAll('[data-reader-task]')].find(b=>b.dataset.readerTask===${JSON.stringify(TASK)});if(!b)throw Error('no such task control');b.click()})()`);
  observed=await evaluate(`(async()=>{
    const row0=()=>document.querySelector('[data-reader-query-row]');
    const fieldSelect=row0().querySelector('[data-reader-query-field]');
    const methodOption=[...fieldSelect.options].find(o=>o.textContent.includes('适配方式'));
    if(!methodOption)throw Error('the page offers no way to state the adaptation method');
    fieldSelect.value=methodOption.value;fieldSelect.dispatchEvent(new Event('change',{bubbles:true}));
    const editor=(r)=>r.querySelector('[data-reader-query-value]');
    editor(row0()).value='替换';editor(row0()).dispatchEvent(new Event('input',{bubbles:true}));
    // the second value of the SAME condition, added inside the row
    const addValue=row0().querySelector('[data-reader-add-value]');
    if(!addValue)throw Error('the page offers no way for the reader to state a second value');
    addValue.click();
    const extra=row0().querySelector('[data-reader-extra-value]');
    if(!extra)throw Error('a second value control was offered but none appeared');
    extra.value='反色';extra.dispatchEvent(new Event('input',{bubbles:true}));
    return {
      rows:autoFEReader.plan.records.map(r=>({id:r.id,
        reasons:[...document.querySelectorAll('[data-record="'+r.id+'"] [data-match-reason]')].map(el=>({property:el.dataset.matchProperty,value:el.dataset.matchValue,text:el.textContent}))})),
      query:autoFEReader.plan.query,
      verify:autoFEReader.verify(),
      rowCount:document.querySelectorAll('[data-reader-query-row]').length
    };
  })()`);
}catch(error){
  // A page that cannot present the sentence at all is a measured failure of the same judgement.
  unreachable=String(error?.message??error).split(';')[0].slice(0,240);
}finally{
  try{await browser?.close();await host?.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){console.error('cleanup: '+error.message);process.exitCode=1;}
}

const failures=[];
if(unreachable)failures.push('the page could not present the sentence at all: '+unreachable);
if(!unreachable){
  const visible=observed.rows.map(r=>r.id).sort();
  const missing=expected.filter(id=>!visible.includes(id));
  const extra=visible.filter(id=>!expected.includes(id));
  if(missing.length)failures.push(`${missing.length} parameters of the stated situations are missing: ${missing.join(', ')}`);
  if(extra.length)failures.push(`${extra.length} parameters outside the stated situations came back: ${extra.join(', ')}`);
  // One condition, not two rows: the sentence must not have been spelled as a second condition.
  if(observed.rowCount!==1)failures.push(`the sentence used ${observed.rowCount} condition rows; it is ONE condition with two values`);
  // The applied query carries both values on ONE field.
  // The reader states the LABEL the page shows ("替换"/"反色"); the stored method id is an internal
  // name the page never displays, so comparing against it would be judging the reader's word against
  // a word they were never shown.
  const stated=observed.query?.['method'];
  const statedLabels=Object.values(METHOD_LABEL).sort().join(',');
  if(!Array.isArray(stated)||stated.length!==2||[...stated].sort().join(',')!==statedLabels)
    failures.push(`the applied query is not both stated values of one field: ${JSON.stringify(observed.query)}`);
  if(observed.verify?.ok!==true)failures.push('the page failed its own verification: '+JSON.stringify(observed.verify?.errors));
  // Each row must say WHICH stated value brought it in, and it must be the row's own situation.
  const byId=new Map(parameters.map(p=>[p.id,p]));
  for(const row of observed.rows){
    const parameter=byId.get(row.id);if(!parameter)continue;
    const ownLabel=METHOD_LABEL[parameter.method];
    const named=row.reasons.map(r=>String(r.value));
    if(!named.includes(parameter.method)&&!named.includes(ownLabel))
      failures.push(`row ${row.id} does not state which stated value brought it in (reasons: ${JSON.stringify(row.reasons)})`);
    if(named.length===0)failures.push(`row ${row.id} came back with no stated reason at all`);
  }
}

const report={ok:failures.length===0,model:ARG_PAGE?path.basename(ARG_PAGE):RED_ARM?'red-arm-first-only':'prototype.html',
  sourceParameters:parameters.length,expected:expected.length,
  expectedByMethod:Object.fromEntries(Object.entries(expectedByMethod).map(([k,v])=>[METHOD_LABEL[k],v.length])),
  observed:unreachable?null:observed.rows.map(r=>r.id).sort(),query:unreachable?null:observed.query,failures};
if(!RED_ARM){
  const out=ARG_PAGE?path.join(path.dirname(path.resolve(ARG_PAGE)),'accept-multi-value.json'):path.join(directory,'accept-multi-value.json');
  await fs.writeFile(out,JSON.stringify({...report,sourceSHA256:hash(await fs.readFile(path.join(directory,'transcriptions.json')))},null,2)+'\n');
}
console.log(JSON.stringify(report));
if(failures.length)process.exitCode=1;
