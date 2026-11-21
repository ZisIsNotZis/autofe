// Business-task acceptance for this case, independent of source-oracle.json and of model.json.
//
// Task under judgement: "show me the phones whose reference starting price is BETWEEN two bounds".
// The expected answer is re-derived from the FROZEN SOURCE DOM only (product card title + price
// text), by structure -- no product name, no price and no record id is written into this file, and
// nothing under semantic/ is imported. The observed answer comes from the delivered page through the
// reader's own numeric control, using the range comparison the reader selects.
//
//   node benchmarks/cases/huawei-cn-consumer-phones/accept-price-range.mjs
//   node ... --model <model.json>        # negative arm: judge a rebuilt page from another model
//   node ... --red-arm-upper           # negative arm: only the lower end is applied (must go red)
//
// Exit 0 = every band agrees in both directions. Exit 1 = at least one differs, printed.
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
// Bands are chosen AFTER reading the frozen prices, and deliberately so: every end below is a price
// that actually occurs in the source (2999, 3399, 5499, 6999, 9999). A band whose ends no phone
// sits on would test the operator but NOT the closed-end rule, which is half the judgement. Choosing
// the ends is choosing the test, and that choice is recorded here rather than left implicit.
const bands=[[2999,3399],[3399,5499],[5499,6999],[6999,9999],[4699,4699]];
const argModel=process.argv.includes('--model')?process.argv[process.argv.indexOf('--model')+1]:null;
const argPage=process.argv.includes('--page')?process.argv[process.argv.indexOf('--page')+1]:null;
const redArmUpper=process.argv.includes('--red-arm-upper');

const clean=s=>s.replace(/<[^>]*>/g,'').replace(/[\u2060\u200b\ufeff]/g,'').trim();
async function sourceRows(){
  const definition=JSON.parse(await fs.readFile(path.join(directory,'case.json'),'utf8'));
  // the capture record names the frozen DOM by digest; the sibling file is the delivered bytes
  const html=await fs.readFile(path.join(benchmark,path.dirname(definition.source.capture),'dom-1440.html'),'utf8');
  const rows=[];
  for(const card of html.split('class="product-wrap"').slice(1)){
    const anchor=card.match(/<a\b[^>]*class="product-title[^"]*"[^>]*>[\s\S]*?<\/a>/);
    if(!anchor)continue;
    const href=anchor[0].match(/href="([^"]*)"/),priceTag=card.match(/class="price-origin"[^>]*>([^<]*)</);
    const quotation=priceTag?clean(priceTag[1]):null,figure=quotation===null?null:quotation.match(/[￥¥]\s*([\d,]+)/);
    rows.push({id:href[1].replace(/\/+$/,'').split('/').pop(),price:figure?Number(figure[1].replace(/,/g,'')):null});
  }
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('duplicate identity in frozen source cards');
  return rows;
}

const source=await sourceRows();
let browser,host,temporary;
const observed={};
try{
  if(argModel){ // rebuild a page from the named model, so a negative arm is judged through the same control
    const model=JSON.parse(await fs.readFile(path.resolve(argModel),'utf8'));
    temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-accept-'));
    const html=buildReaderDocument(model,{appearance:{scheme:'light'},artifactsDirectory:path.join(benchmark,'artifacts')});
    await fs.writeFile(path.join(temporary,'lab.html'),html);
    await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));
  }else{
    temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-accept-'));
    const html=await fs.readFile(argPage?path.resolve(argPage):path.join(directory,'prototype.html'));
    await fs.writeFile(path.join(temporary,'lab.html'),html);
    await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));
  }
  host=await createArtifactHost({bundleRoot:temporary});
  browser=await launchBrowser();
  const {send,evaluate,wait,fill,click}=browser;
  await send('Page.navigate',{url:host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  await click('[data-reader-task=find-phone]');
  for(const [low,high]of bands){
    // the reader control is the only route: one field, the range comparison, two ends
    await fill('[name=reader-query-field]','price');
    // The red arm states the band as a lower bound only. The page stays fully self-consistent and the
    // reader's own control still produces an answer -- so the ONLY thing that can catch it is the
    // closed upper end in the criteria, i.e. the rows this script expects but the answer omits.
    await fill('[name=reader-query-operator]',redArmUpper?'gte':'between');
    await fill('[name=reader-query-value]',String(low));
    if(!redArmUpper)await fill('[name=reader-query-value-upper]',String(high));
    await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
    const visible=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record)');
    const planQuery=await evaluate('autoFEReader.plan.query');
    observed[low+'-'+high]={visible:[...visible].sort(),query:planQuery};
  }
}catch(error){
  // A page that cannot even present the task (no reader API, no query control, no record rows) is a
  // measured failure of the same judgement, not a crash.
  observed.unreachable=String(error?.message??error).split(';')[0].slice(0,240);
}finally{
  try{await browser?.close();await host?.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){console.error('cleanup: '+error.message);process.exitCode=1;}
}

const failures=[];
if(observed.unreachable)failures.push('the page could not present the task at all: '+observed.unreachable);
for(const [low,high]of bands){
  if(observed.unreachable)break;
  const key=low+'-'+high;
  const expected=source.filter(r=>r.price!==null&&r.price>=low&&r.price<=high).map(r=>r.id).sort();
  const visible=observed[key].visible;
  const missing=expected.filter(id=>!visible.includes(id));
  const extra=visible.filter(id=>!expected.includes(id));
  const intended=redArmUpper?{price:{gte:low}}:{price:{between:[low,high]}};
  if(JSON.stringify(observed[key].query)!==JSON.stringify(intended))failures.push(`band ${key}: the control did not apply the intended range (query=${JSON.stringify(observed[key].query)})`);
  if(missing.length)failures.push(`band ${key}: ${missing.length} source-priced rows missing from the page (${missing.slice(0,5).join(', ')})`);
  if(extra.length)failures.push(`band ${key}: ${extra.length} rows the source does not price inside the band (${extra.slice(0,5).join(', ')})`);
}
const unpriced=source.filter(r=>r.price===null).map(r=>r.id);
const leaked=observed.unreachable?[]:unpriced.filter(id=>Object.values(observed).some(o=>o.visible.includes(id)));
if(leaked.length)failures.push(`rows the source never prices appeared inside a band as if known: ${leaked.slice(0,5).join(', ')}`);
const report={ok:failures.length===0,model:argPage?path.basename(argPage):argModel?path.basename(argModel):'prototype.html',redArm:redArmUpper?'upper-end-dropped':null,sourceRows:source.length,sourceUnpriced:unpriced.length,bands:observed.unreachable?null:Object.fromEntries(bands.map(([l,h])=>[l+'-'+h,observed[l+'-'+h].visible.length])),failures};
// The delivered verdict belongs to the delivered page. An `--model`/red arm writes beside its own
// input instead, so judging a negative arm can never overwrite the case result.
const out=argPage?path.join(path.dirname(path.resolve(argPage)),'accept-price-range.json'):argModel?path.join(path.dirname(path.resolve(argModel)),'accept-price-range.json'):redArmUpper?path.join(directory,'accept-price-range.red.json'):path.join(directory,'accept-price-range.json');
await fs.writeFile(out,JSON.stringify({...report,sourceSHA256:hash(await fs.readFile(path.join(benchmark,path.dirname(JSON.parse(await fs.readFile(path.join(directory,'case.json'),'utf8')).source.capture),'dom-1440.html')))},null,2)+'\n');
console.log(JSON.stringify(report));
if(failures.length)process.exitCode=1;
