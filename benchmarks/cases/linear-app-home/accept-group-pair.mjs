// Business-task acceptance for linear-app-home: TWO values of ONE field, judged independently.
//
//   node benchmarks/cases/linear-app-home/accept-group-pair.mjs
//   node ... --page <prototype.html>     # judge another built page through the same control
//
// Declared intent (declared-tasks.json), verbatim:
//   collect-resources-for-two-groups: "query field 原站分组 states BOTH Product and Features as one
//     condition -> exactly the entries of either group, each row saying which of the two stated values
//     brought it in"
//
// Why this is a real sentence and not a made-up one: the source page's resource menu is grouped, and a
// reader comparing what Linear ships as a PRODUCT versus what it ships as FEATURES needs both lists at
// once. The answer necessarily spans two groups, and the two groups are different records.
//
// The expected set is re-derived from the frozen source oracle's `resourceGroups` by STRUCTURE: no
// resource id, no label and no href is written into this file, and nothing under semantic/ is imported.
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
const STATED=['Product','Features'];          // the two groups this sentence names
const FIELD_LABEL='原站分组';
const TASK='find-provider-resources';
const ARG_PAGE=process.argv.includes('--page')?process.argv[process.argv.indexOf('--page')+1]:null;

const oracle=JSON.parse(await fs.readFile(path.join(directory,'source-oracle.json'),'utf8'));
const groups=oracle.resourceGroups;
if(!Array.isArray(groups)||!groups.length)throw Error('the frozen oracle carries no resource groups, so the sentence cannot be judged');
const expectedByGroup=Object.fromEntries(STATED.map(label=>{
  const group=groups.find(g=>g.label===label);
  if(!group)throw Error(`the frozen oracle no longer has a "${label}" group, so the sentence cannot be judged`);
  return [label,[...new Set(group.links.map(l=>l.href))].sort()];
}));
// "Either" is only a cross-record sentence if both groups really exist and share nothing.
const overlap=expectedByGroup.Product.filter(href=>expectedByGroup.Features.includes(href));
if(overlap.length)throw Error('the two stated groups share entries, so "either" would not be cross-record');
const expectedAll=[...new Set([...expectedByGroup.Product,...expectedByGroup.Features])].sort();

let page=ARG_PAGE?await fs.readFile(path.resolve(ARG_PAGE)):await fs.readFile(path.join(directory,'prototype.html'));
let browser,host,temporary,observed=null,unreachable=null;
try{
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-grouppair-'));
  await fs.writeFile(path.join(temporary,'lab.html'),page);
  await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(page)}}));
  host=await createArtifactHost({bundleRoot:temporary});
  browser=await launchBrowser();
  const {send,evaluate,wait}=browser;
  await send('Page.navigate',{url:host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  await evaluate(`(()=>{const b=[...document.querySelectorAll('[data-reader-task]')].find(b=>b.dataset.readerTask===${JSON.stringify(TASK)});if(!b)throw Error('no such task control');b.click()})()`);
  observed=await evaluate(`(()=>{
    const row=()=>document.querySelector('[data-reader-query-row]');
    const select=row().querySelector('[data-reader-query-field]');
    const option=[...select.options].find(o=>o.textContent.trim()===${JSON.stringify(FIELD_LABEL)});
    if(!option)throw Error('the page offers no way to state the source group');
    select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));
    const first=row().querySelector('[data-reader-query-value]');
    first.value=${JSON.stringify(STATED[0])};first.dispatchEvent(new Event('input',{bubbles:true}));
    const add=row().querySelector('[data-reader-add-value]');
    if(!add)throw Error('the page offers no way to state a second value');
    add.click();
    const extra=row().querySelector('[data-reader-extra-value]');
    if(!extra)throw Error('a second value control was offered but none appeared');
    extra.value=${JSON.stringify(STATED[1])};extra.dispatchEvent(new Event('input',{bubbles:true}));
    // Collect only what the page shows; all normalisation happens back in Node, so a mistake in the
    // comparison can never hide inside the page expression.
    const rows=[];
    for(const record of document.querySelectorAll('[data-record]')){
      const anchor=record.querySelector('a[href]');
      const groupCell=record.querySelector('[data-property=group]');
      rows.push({
        id:record.dataset.record,
        rawHref:anchor?anchor.getAttribute('href'):null,
        group:groupCell?groupCell.textContent.trim():null,
        reasons:[...record.querySelectorAll('[data-match-reason]')].map(function(el){return el.dataset.matchValue;})
      });
    }
    return {rows:rows,query:autoFEReader.plan.query,verify:autoFEReader.verify(),conditionRows:document.querySelectorAll('[data-reader-query-row]').length};
  })()`);
}catch(error){
  unreachable=String(error?.message??error).split(';')[0].slice(0,240);
}finally{
  try{await browser?.close();await host?.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){console.error('cleanup: '+error.message);process.exitCode=1;}
}

const failures=[];
if(unreachable)failures.push('the page could not present the sentence at all: '+unreachable);
if(!unreachable){
  // The page renders absolute URLs (https://linear.app/agents) while the frozen menu records the path
  // the link points to (/agents). The path is the identity both sides share.
  const pathOf=raw=>{
    if(!raw)return null;
    let p;
    try{p=new URL(raw).pathname;}catch{p=raw;}
    if(!p.startsWith('/'))p='/'+p;
    while(p.length>1&&p.endsWith('/'))p=p.slice(0,-1);
    return p;
  };
  const hrefs=[...new Set(observed.rows.map(r=>pathOf(r.rawHref)).filter(Boolean))].sort();
  const missing=expectedAll.filter(h=>!hrefs.includes(h));
  const extra=hrefs.filter(h=>!expectedAll.includes(h));
  if(missing.length)failures.push(`${missing.length} entries of the two stated groups are missing: ${missing.slice(0,6).join(', ')}`);
  if(extra.length)failures.push(`${extra.length} entries outside the two stated groups came back: ${extra.slice(0,6).join(', ')}`);
  if(observed.conditionRows!==1)failures.push(`the sentence used ${observed.conditionRows} condition rows; it is ONE condition with two values`);
  const stated=observed.query?.group;
  if(!Array.isArray(stated)||stated.length!==2||[...stated].sort().join(',')!==[...STATED].sort().join(','))
    failures.push(`the applied query is not both stated groups of one field: ${JSON.stringify(observed.query)}`);
  if(observed.verify?.ok!==true)failures.push('the page failed its own verification: '+JSON.stringify(observed.verify?.errors));
  // Every row must say which of the two groups brought it in.
  for(const row of observed.rows){
    if(!row.reasons.some(v=>STATED.includes(v)))
      failures.push(`row ${row.id} does not state which stated group brought it in (reasons: ${JSON.stringify(row.reasons)})`);
  }
}

const report={ok:failures.length===0,model:ARG_PAGE?path.basename(ARG_PAGE):'prototype.html',
  expectedByGroup:Object.fromEntries(Object.entries(expectedByGroup).map(([k,v])=>[k,v.length])),expected:expectedAll.length,
  observed:unreachable?null:observed.rows.map(r=>r.rawHref).filter(Boolean).sort(),
  query:unreachable?null:observed.query,failures};
if(!ARG_PAGE)await fs.writeFile(path.join(directory,'accept-group-pair.json'),JSON.stringify({...report,sourceSHA256:oracle.sourceDocumentSHA256},null,2)+'\n');
console.log(JSON.stringify(report));
if(failures.length)process.exitCode=1;
