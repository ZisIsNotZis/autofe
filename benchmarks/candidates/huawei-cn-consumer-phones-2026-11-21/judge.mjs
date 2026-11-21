// Frozen candidate entry point.
//
//   node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/judge.mjs
//
// Exit 0 = the frozen bytes are intact AND the delivered page still answers the business task.
// Exit 1 = either an identity mismatch (a frozen file changed) or a wrong answer; both are printed
//          with the names of the files/rows involved.
//
// The judgement reads NOTHING from the working tree except the four harness modules listed in
// MANIFEST.json under "toolchain"; those are hashed and must match too. Its inputs are the frozen
// copies in this directory: source/dom-1440.html for the expected answer, prototype.html for the
// observed one. Editing a frozen file therefore cannot change the answer quietly -- it fails the
// identity step first.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {THRESHOLDS,expectedFor,sourceRows} from './derive-expected.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),repository=path.resolve(here,'../../..');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const failures=[];

// 1. Identity. A frozen candidate whose bytes moved is no longer the thing that was judged.
const manifest=JSON.parse(await fs.readFile(path.join(here,'MANIFEST.json'),'utf8'));
const identities={};
for(const [file,expected] of Object.entries(manifest.files)){
  let bytes;
  try{bytes=await fs.readFile(path.join(here,file));}
  catch(error){failures.push(`frozen file is missing: ${file} (${error.code})`);identities[file]={ok:false,reason:'missing'};continue;}
  const actual={size:bytes.length,sha256:hash(bytes)};
  identities[file]=expected.size===actual.size&&expected.sha256===actual.sha256?{ok:true,...actual}:{ok:false,expected,actual};
  if(!identities[file].ok)failures.push(`frozen file identity mismatch: ${file} (MANIFEST says ${expected.size} B ${expected.sha256.slice(0,16)}, disk has ${actual.size} B ${actual.sha256.slice(0,16)})`);
}
for(const [file,expected] of Object.entries(manifest.toolchain)){
  let bytes;
  try{bytes=await fs.readFile(path.join(repository,file));}
  catch(error){failures.push(`harness module is missing: ${file}`);continue;}
  if(hash(bytes)!==expected.sha256)failures.push(`harness module drifted from the frozen toolchain: ${file} (${expected.sha256.slice(0,16)} -> ${hash(bytes).slice(0,16)}); re-freeze, do not silently re-judge`);
}
if(failures.length){
  process.stdout.write(JSON.stringify({ok:false,stage:'identity',candidate:manifest.id,failures},null,2)+'\n');
  await new Promise(done=>process.stdout.write('',done));
  process.exit(1);
}

// 2. Expected answer, from the frozen source DOM by structure only.
const sourceHtml=await fs.readFile(path.join(here,'source/dom-1440.html'),'utf8');
const rows=sourceRows(sourceHtml);
const expected=Object.fromEntries(THRESHOLDS.map(t=>[t,expectedFor(rows,t)]));
const unpriced=rows.filter(row=>row.price===null).map(row=>row.id);

// 3. Observed answer, through the reader's own control on the frozen delivered page.
const {createArtifactHost}=await import(pathToFileURL(path.join(repository,'semantic/artifact-host.mjs')).href);
const {launchBrowser}=await import(pathToFileURL(path.join(repository,'semantic/test-browser.mjs')).href);
const page=await fs.readFile(path.join(here,'prototype.html'));
const frozenModel=JSON.parse(await fs.readFile(path.join(here,'model.json'),'utf8'));
const sortKeys=value=>Array.isArray(value)?value.map(sortKeys):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sortKeys(value[key])])):value;

const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-candidate-'));
let browser,host;const observed={};let modelInPageIsFrozen=null;
try{
  await fs.writeFile(path.join(temporary,'lab.html'),page);
  await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(page)}}));
  host=await createArtifactHost({bundleRoot:temporary});
  browser=await launchBrowser();
  const {send,evaluate,wait,fill,click}=browser;
  await send('Page.navigate',{url:host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});

  // The page carries its own model. If that model is not the frozen model.json, the delivered page
  // and the recorded model are two different objects and the verdict would be about neither.
  const inlined=await evaluate('JSON.stringify(globalThis.AUTOFE_READER.model)');
  const inlinedHash=hash(JSON.stringify(sortKeys(JSON.parse(inlined)))),frozenHash=hash(JSON.stringify(sortKeys(frozenModel)));
  modelInPageIsFrozen=inlinedHash===frozenHash;
  if(!modelInPageIsFrozen)failures.push(`the page's inlined model is not the frozen model.json (page ${inlinedHash.slice(0,16)}, frozen ${frozenHash.slice(0,16)})`);

  await click('[data-reader-task=find-phone]');
  for(const threshold of THRESHOLDS){
    await fill('[name=reader-query-field]','price');
    await fill('[name=reader-query-operator]','lte');
    await fill('[name=reader-query-value]',String(threshold));
    await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
    observed[threshold]={visible:[...await evaluate('[...document.querySelectorAll("[data-record]")].map(row=>row.dataset.record)')].sort(),query:await evaluate('autoFEReader.plan.query')};
  }
}catch(error){
  failures.push('the page could not present the task at all: '+String(error?.message??error).split(';')[0].slice(0,240));
}finally{
  try{await browser?.close();await host?.close();await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){console.error('cleanup: '+error.message);process.exitCode=1;}
}

// 4. Both directions, per threshold, plus "never priced is not zero".
if(!failures.some(failure=>failure.startsWith('the page could not present'))){
  for(const threshold of THRESHOLDS){
    const want=expected[threshold],got=observed[threshold].visible;
    const missing=want.filter(id=>!got.includes(id)),extra=got.filter(id=>!want.includes(id));
    if(JSON.stringify(observed[threshold].query)!==JSON.stringify({price:{lte:threshold}}))failures.push(`threshold ${threshold}: the control did not apply the intended condition (query=${JSON.stringify(observed[threshold].query)})`);
    if(missing.length)failures.push(`threshold ${threshold}: ${missing.length} source-priced rows missing from the page (${missing.slice(0,5).join(', ')})`);
    if(extra.length)failures.push(`threshold ${threshold}: ${extra.length} rows the source does not price at or below the bound (${extra.slice(0,5).join(', ')})`);
  }
  const leaked=unpriced.filter(id=>Object.values(observed).some(reading=>reading.visible.includes(id)));
  if(leaked.length)failures.push(`rows the source never prices appeared under a bound as if known: ${leaked.slice(0,5).join(', ')}`);
}

const reading={
  ok:failures.length===0,
  candidate:manifest.id,
  frozen:Object.fromEntries(Object.entries(manifest.files).map(([file,identity])=>[file,`${identity.size} ${identity.sha256.slice(0,16)}`])),
  sourceRows:rows.length,
  sourceUnpriced:unpriced.length,
  thresholds:Object.fromEntries(THRESHOLDS.map(t=>[t,observed[t]?.visible.length??null])),
  modelInPageIsFrozen,
  failures
};
console.log(JSON.stringify(reading,null,2));
if(failures.length)process.exitCode=1;
