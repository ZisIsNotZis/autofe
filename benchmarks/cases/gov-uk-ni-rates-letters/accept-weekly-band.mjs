// Business-task acceptance for this case, independent of source-oracle.json and of model.json.
//
// Task under judgement (case.json's own goal, and the page's own table): "I earn £F a week. WHICH
// income band does that fall in, and what rate applies to my category letter in that band?"
//
// The expected answer is re-derived from the FROZEN SOURCE DOM only: the three column headings of
// each table are parsed into bands, and the cells of each row into rates. No threshold figure, rate,
// letter or record id is written in this file, and nothing under semantic/ is imported.
//
//   node benchmarks/cases/gov-uk-ni-rates-letters/accept-weekly-band.mjs
//   node ... --model <model.json>   # negative arm: judge a page rebuilt from another model
//
// Exit 0 = every figure agrees in both directions. Exit 1 = at least one cell differs, printed.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const directory=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(directory,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const clean=s=>s.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/[\u2060\u200b\ufeff]/g,'').trim();
const money=s=>Number(String(s).replace(/[£,\s]/g,''));
const argModel=process.argv.includes('--model')?process.argv[process.argv.indexOf('--model')+1]:null;
// A page path is how a negative arm is judged: the real pre-change bytes, not a hand-edited copy.
const argPage=process.argv.includes('--page-from')?process.argv[process.argv.indexOf('--page-from')+1]:null;

// ---- expectation, from the frozen page's own table headings -------------------------------
async function sourceBands(){
  const definition=JSON.parse(await fs.readFile(path.join(directory,'case.json'),'utf8'));
  const raw=(await fs.readFile(path.join(benchmark,path.dirname(definition.source.capture),'dom-1440.html'),'utf8'))
    .replace(/\\u003c/g,'<').replace(/\\u003e/g,'>');
  // The frozen capture embeds the same table markup more than once (page body and the JSON island),
  // so the rate tables are selected by their OWN first column heading, not by position in the file.
  const tables=raw.split('<table').slice(1).map(chunk=>chunk.split('</table>')[0])
    .filter(chunk=>/<th scope="col">\s*Category letter\s*<\/th>/.test(chunk.split('</thead>')[0]??''));
  if(tables.length<2)throw Error('expected the employee and employer rate table, found '+tables.length);
  const distinct=[];for(const chunk of tables)if(!distinct.includes(chunk))distinct.push(chunk);
  if(distinct.length!==2)throw Error('expected two distinct rate tables, found '+distinct.length);
  tables.length=0;tables.push(...distinct);
  const parsed=tables.map(chunk=>{
    const head=chunk.split('</thead>')[0];
    const headings=[...head.matchAll(/<th scope="col">([\s\S]*?)<\/th>/g)].map(m=>clean(m[1]));
    // the first column is the category letter itself, the rest are the bands
    const letterColumn=headings.shift();
    const body=chunk.split('<tbody>')[1]??'';
    // The frozen markup writes one row header as "E&nbsp;". A pattern that only accepts a bare
    // capital silently dropped that whole category letter from the expected set -- a shrunken
    // denominator that would have read as "the page agrees". The header is therefore captured as
    // text and cleaned, and the parsed row count is asserted against the table's own row headers.
    const headerCount=[...body.matchAll(/<th scope="row">/g)].length;
    const rows=[...body.matchAll(/<th scope="row">([\s\S]*?)<\/th>((?:\s*<td>[^<]*<\/td>)+)/g)].map(m=>({
      letter:clean(m[1].replace(/&nbsp;|&#160;/g,' ')).replace(/[^A-Za-z]/g,'').toUpperCase(),values:[...m[2].matchAll(/<td>([^<]*)<\/td>/g)].map(c=>clean(c[1]))}));
    if(headings.length!==3||rows.length===0||rows.some(r=>r.values.length!==3))throw Error('unexpected table shape: '+letterColumn);
    if(rows.length!==headerCount)throw Error(`parsed ${rows.length} of ${headerCount} rows in ${letterColumn}`);
    if(new Set(rows.map(r=>r.letter)).size!==rows.length)throw Error('duplicate or empty category letter in '+letterColumn);
    return {letterColumn,headings,rows};
  });
  const band=head=>{
    const two=head.match(/^£([\d,.]+) to £([\d,.]+)/),over=head.match(/^Over £([\d,.]+)/);
    if(two)return {from:money(two[1]),to:money(two[2])};
    if(over)return {above:money(over[1])};
    throw Error('unparsed band heading: '+head);
  };
  return parsed.map((table,index)=>({...table,payer:index===0?'employee':'employer',bands:table.headings.map(band)}));
}
const holds=(span,figure)=>'above'in span?figure>span.above:figure>=span.from&&figure<=span.to;
const source=await sourceBands();
// Every figure below is derived from the parsed headings, not typed: each band's two ends, one
// penny inside each end, and one penny outside the lowest band. The endpoints are what decide the
// "Over" rule, so they must be in the list rather than chosen by hand.
const figures=new Set();
for(const table of source)for(const span of table.bands){
  if('above'in span)figures.add(span.above).add(span.above+0.01);
  else{figures.add(span.from).add(span.from-0.01).add(span.to).add(span.to+0.01);}
}
const ordered=[...figures].filter(f=>Number.isFinite(f)&&f>0).sort((a,b)=>a-b);

const expectedAt=figure=>source.flatMap(table=>table.bands.flatMap((span,index)=>
  holds(span,figure)?table.rows.map(row=>({
    cell:`${table.payer}/${row.letter}/${index+1}`,
    letter:row.letter,
    rate:row.values[index],
    heading:table.headings[index],
  })):[]));

// ---- observation, through the delivered page's own controls -------------------------------
let browser,host,temporary;const observed={},unreadable=new Set();
try{
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-band-'));
  const html=argModel
    ?buildReaderDocument(JSON.parse(await fs.readFile(path.resolve(argModel),'utf8')),{appearance:{scheme:'light'}})
    :await fs.readFile(argPage?path.resolve(argPage):path.join(directory,'prototype.html'),'utf8');
  await fs.writeFile(path.join(temporary,'lab.html'),html);
  await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));
  host=await createArtifactHost({bundleRoot:temporary});
  browser=await launchBrowser();
  const {send,evaluate,wait,fill,click}=browser;
  await send('Page.navigate',{url:host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  let step='open the page';
  for(const figure of ordered){
    try{
      // The task control is looked for EVERY time: on a page that never offered this question, the
      // answer is "the page cannot present the task", which is this judgement's failure, not a crash.
      // `step` names which control was missing, because "the page could not be read" alone does not
      // tell a reader whether the question was absent or the numeric input was.
      step='open the income-band question';
      await click('[data-reader-task=which-band-applies]');
      step='choose the weekly-band field';
      await fill('[name=reader-query-field]','band');
      step='choose how the band is asked about';
      await fill('[name=reader-query-operator]','contains');
      step='state the weekly figure';
      await fill('[name=reader-query-value]',String(figure));
      step='read the answered rows';
      await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
      const read=await evaluate(`(()=>{const rows=[...document.querySelectorAll('[data-record]')];return {query:autoFEReader.plan.query,cells:rows.map(row=>({
        letter:(row.querySelector('[data-property="letter"]')??{textContent:''}).textContent.trim(),
        heading:(row.querySelector('[data-property="bandLabel"]')??{textContent:''}).textContent.trim(),
        rate:(row.querySelector('[data-property="rate"]')??{textContent:''}).textContent.trim(),
        bandText:(row.querySelector('[data-property="band"]')??{innerText:'',textContent:''}).innerText||''}))}})()`);
      observed[figure]=read;
    }catch(error){unreadable.add(figure);observed[figure]={step,error:String(error?.message??error).split(';')[0].slice(0,160)};}
  }
}finally{
  try{await browser?.close();await host?.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){console.error('cleanup: '+error.message);process.exitCode=1;}
}

// ---- judgement ----------------------------------------------------------------------------
const failures=[];
if(ordered.length===0)failures.push('the frozen page yielded no band ends, so this judgement has no population');
for(const figure of ordered){
  if(unreadable.has(figure)){failures.push(`£${figure}: the page never offered the question -- failed at "${observed[figure].step}" (${observed[figure].error}) -- not measured, not a pass`);continue;}
  const {cells,query}=observed[figure];
  const want=expectedAt(figure),got=cells;
  if(JSON.stringify(query)!==JSON.stringify({band:{contains:figure}}))
    failures.push(`£${figure}: the control did not apply the intended condition (query=${JSON.stringify(query)})`);
  const missing=want.filter(w=>!got.some(g=>g.letter===w.letter&&g.heading===w.heading&&g.rate===w.rate));
  const surplus=got.filter(g=>!want.some(w=>w.letter===g.letter&&w.rate===g.rate&&w.heading===g.heading));
  if(missing.length)failures.push(`£${figure}: ${missing.length} source cells missing (${missing.slice(0,3).map(c=>c.letter+' '+c.rate).join(', ')})`);
  if(surplus.length)failures.push(`£${figure}: ${surplus.length} rows the source does not place here (${surplus.slice(0,3).map(c=>c.letter+' '+c.rate).join(', ')})`);
  // A cell whose source value is "N/A" must never be presented as a rate of zero.
  for(const row of got)if(row.rate==='0%'&&want.some(w=>w.letter===row.letter&&w.heading===row.heading&&w.rate==='N/A'))
    failures.push(`£${figure}: ${row.letter} states N/A in this band but the page shows 0%`);
  // The band the page prints must be the source's own heading for the row it answered with.
  for(const row of got)if(!want.some(w=>w.heading===row.heading))
    failures.push(`£${figure}: ${row.letter} is shown under a band heading the source does not use: ${row.heading}`);
}
const report={ok:failures.length===0,page:argModel?path.basename(argModel):argPage?path.basename(argPage):'prototype.html',
  figures:ordered,bandsPerTable:source.map(t=>t.bands.length),cellsPerTable:source.map(t=>t.rows.length),
  counts:Object.fromEntries(ordered.map(f=>[String(f),unreadable.has(f)?null:observed[f].cells.length])),failures};
// The delivered verdict belongs to the delivered page; an arm writes beside its own input, so
// judging a negative arm can never overwrite the case result.
const out=argModel?path.join(path.dirname(path.resolve(argModel)),'accept-weekly-band.json'):argPage?path.join(path.dirname(path.resolve(argPage)),'accept-weekly-band.json'):path.join(directory,'accept-weekly-band.json');
await fs.writeFile(out,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
if(failures.length)process.exitCode=1;
