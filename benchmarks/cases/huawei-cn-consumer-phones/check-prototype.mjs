import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';
// #1119: numeric/currency ownership instead of verbatim source wording, plus the independent 16th check.
import {check as sourceCheck, figuresOf as sourceFiguresOf, documentCurrency as sourceDocumentCurrency} from '../../source-numbers.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url)),oracle=JSON.parse(await fs.readFile(new URL('./source-oracle.json',import.meta.url),'utf8'));
// 原生点击取证：静态 href 与真实点击去向不同，模型只能引用实际观察到的那个。
const purchaseIndex=JSON.parse(await fs.readFile(new URL('./purchase-inspection.json',import.meta.url),'utf8')),purchase=JSON.parse(await fs.readFile(new URL('./'+purchaseIndex.observation,import.meta.url),'utf8'));
// #1212: this case's declared task face. Both tasks need the numeric field selector, a comparison
// operator and a threshold -- reading the rendered rows cannot produce either answer.
const declaredTasks=JSON.parse((await fs.readFile(new URL('./declared-tasks.json',import.meta.url))).toString('utf8'));
const taskEvidence={};
await checkReaderCase({directory,script:import.meta.url,declaredTasks,declaredTasksBytes:await fs.readFile(new URL('./declared-tasks.json',import.meta.url)),taskEvidence,scenes:[{id:'prototype',task:'find-phone',preview:true,query:{series:'nova'}},{id:'budget',task:'find-phone',preview:true,query:{price:{lte:5000}}},{id:'comparison',task:'compare-phones',preview:true}],inspect:async({browser,model,check})=>{
  const {evaluate}=browser;
  // #1212: drive the two declared tasks here, with reader controls only.
  const pickField=async label=>{
    await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.indexOf(' + JSON.stringify(label) + ')>=0);if(!o)throw Error("no such query field");s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}))})()');
  };
  const rowsNow=async()=>evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({name:(r.querySelector("[data-property=name]")??{}).textContent?.trim()??null,price:(r.querySelector("[data-property=price]")??{}).textContent?.trim()??null,battery:(r.querySelector("[data-property=battery]")??{}).textContent?.trim()??null}))');
  try{
    await browser.click('[data-reader-task=find-phone]');
    await pickField('参考起价');
    await browser.fill('[name=reader-query-operator]','lte');
    await browser.fill('[name=reader-query-value]','3000');
    const rows=await rowsNow();
    const prices=rows.map(r=>Number(String(r.price).replace(/[^0-9.]/g,'')));
    taskEvidence['filter-catalogue-by-price-bound']={status:rows.length>0&&rows.length<54&&prices.every(n=>Number.isFinite(n)&&n<=3000)?'passed':'failed',evidence:{rows:rows.length,total:await evaluate('autoFEReader.plan.collection.total'),maxPrice:Math.max(...prices.filter(Number.isFinite)),status:await evaluate('(document.querySelector("[data-reader-query-status]")??{}).textContent??null')}};
  }catch(error){taskEvidence['filter-catalogue-by-price-bound']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,200)}};}
  try{
    await browser.click('[data-reader-task=compare-phones]');
    await pickField('电池典型容量');
    await browser.fill('[name=reader-query-operator]','gte');
    await browser.fill('[name=reader-query-value]','6000');
    const rows=await rowsNow();
    const caps=rows.map(r=>Number(String(r.battery).replace(/[^0-9.]/g,'')));
    taskEvidence['compare-rows-by-battery-bound']={status:rows.length>0&&caps.every(n=>Number.isFinite(n)&&n>=6000)?'passed':'failed',evidence:{rows:rows.length,minBattery:Math.min(...caps.filter(Number.isFinite)),values:caps}};
  }catch(error){taskEvidence['compare-rows-by-battery-bound']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,200)}};}
  // #1446: a RANGE is one condition on one quantity with both ends. The independent reading
  // (accept-price-range.mjs) re-derives the expected phone set from the frozen source DOM alone; here
  // the same judgement is driven through the delivered page's own control, and a reversed pair is put
  const rangeSteps=[];
  const rangeStep=async(name,fn)=>{try{const value=await fn();rangeSteps.push({name,ok:true,...(value===undefined?{}:{value})});return value;}catch(error){rangeSteps.push({name,ok:false,error:String(error&&error.message||error).slice(0,300)});throw error;}};
  try{
    await rangeStep('open the phone catalogue',()=>browser.click('[data-reader-task=find-phone]'));
    // Both ends are prices that ACTUALLY occur in the source (3399 = nova16, 5499 = four models), so
    // the closed-end rule is put to the test instead of being asserted over an empty set.
    const low=3399,high=5499;
    await rangeStep('choose the reference starting price',()=>pickField('参考起价'));
    await rangeStep('choose the range comparison',()=>browser.fill('[name=reader-query-operator]','between'));
    await rangeStep('state the lower end',()=>browser.fill('[name=reader-query-value]',String(low)));
    await rangeStep('state the upper end',()=>browser.fill('[name=reader-query-value-upper]',String(high)));
    const rows=await rangeStep('read the answered rows',()=>rowsNow());
    const prices=rows.map(r=>Number(String(r.price).replace(/[^0-9.]/g,'')));
    const inBand=prices.every(n=>Number.isFinite(n)&&n>=low&&n<=high);
    const planQuery=await rangeStep('read the applied query',()=>evaluate('autoFEReader.plan.query'));
    const atEnds=oracle.catalog.filter(p=>p.price===low||p.price===high).map(p=>p.id).sort();
    const visible=await rangeStep('read the visible identities',()=>evaluate('[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record)'));
    const endsAreVisible=atEnds.length>0&&atEnds.every(id=>visible.includes(id));
    // A reversed pair must be refused AND the rows left on screen must not be presented as its answer.
    await rangeStep('state the ends backwards',async()=>{await browser.fill('[name=reader-query-value]',String(high));await browser.fill('[name=reader-query-value-upper]',String(low));});
    const reversed=await rangeStep('read the refusal',()=>evaluate('({error:document.querySelector("[data-reader-query-error]").textContent.trim(),stale:document.querySelector("[data-reader-query-status]").dataset.stale==="true"})'));
    const reversedRefused=Boolean(reversed.error)&&reversed.stale;
    await rangeStep('state the ends correctly again',async()=>{await browser.fill('[name=reader-query-value]',String(low));await browser.fill('[name=reader-query-value-upper]',String(high));});
    const recovered=await rangeStep('read the recovered state',()=>evaluate('({stale:document.querySelector("[data-reader-query-status]").dataset.stale==="true",verify:autoFEReader.verify().ok})'));
    const status=rows.length>0&&rows.length<54&&inBand&&endsAreVisible&&reversedRefused&&recovered.verify&&!recovered.stale&&JSON.stringify(planQuery)===JSON.stringify({price:{between:[low,high]}});
    taskEvidence['filter-catalogue-by-price-range']={status:status?'passed':'failed',evidence:{band:[low,high],rows:rows.length,total:await evaluate('autoFEReader.plan.collection.total'),minPrice:Math.min(...prices.filter(Number.isFinite)),maxPrice:Math.max(...prices.filter(Number.isFinite)),query:planQuery,recordsAtEnds:atEnds.length,recordsAtEndsVisible:endsAreVisible,reversedPairRefused:reversedRefused,reversedError:reversed.error,staleAfterRecovery:recovered.stale,steps:rangeSteps}};
  }catch(error){taskEvidence['filter-catalogue-by-price-range']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,300),steps:rangeSteps}};}
  // #1467: declared task `state-what-a-bound-could-not-decide`. The expectation (which records state
  // no price) is re-derived from the frozen source; the page is asked through its own control. The
  // task is passed only if the statement names exactly those records AND the answer set did not move
  // AND removing the statement from the live page fails verification -- the last part stops this from
  // being a check that would stay green if the sentence were deleted.
  const undecidedSteps=[];
  const undecidedStep=async(name,fn)=>{try{const value=await fn();undecidedSteps.push({name,ok:true,...(value===undefined?{}:{value})});return value;}catch(error){undecidedSteps.push({name,ok:false,error:String(error&&error.message||error).slice(0,300)});throw error;}};
  try{
    const unpriced=oracle.catalog.filter(p=>p.price===null).map(p=>p.id).sort(),priced=oracle.catalog.filter(p=>p.price!==null);
    const bound=Math.max(...priced.map(p=>p.price))+1;
    await undecidedStep('open the phone catalogue',()=>browser.click('[data-reader-task=find-phone]'));
    await undecidedStep('state a bound every stated price satisfies',async()=>{await browser.fill('[name=reader-query-field]','price');await browser.fill('[name=reader-query-operator]','lte');await browser.fill('[name=reader-query-value]',String(bound));});
    const read=()=>evaluate('(()=>{const s=document.querySelector("[data-undecided]");return {shown:[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record).sort(),undecided:s?{total:Number(s.dataset.undecidedTotal),fields:[...s.querySelectorAll("[data-undecided-field]")].map(e=>e.dataset.undecidedField),records:[...s.querySelectorAll("[data-undecided-record]")].map(e=>e.dataset.undecidedRecord).sort(),text:s.innerText}:null,verify:autoFEReader.verify().ok}})()');
    const answered=await undecidedStep('read the answer and the statement',read);
    const leaked=answered.shown.filter(id=>unpriced.includes(id));
    const missing=priced.filter(p=>!answered.shown.includes(p.id)).map(p=>p.id);
    await undecidedStep('remove the statement from the live page',()=>evaluate('document.querySelector("[data-undecided]").remove()'));
    const withoutStatement=await evaluate('autoFEReader.verify().ok');
    const rerender=()=>browser.click('[data-reader-task=compare-phones]').then(()=>browser.click('[data-reader-task=find-phone]')).then(()=>browser.fill('[name=reader-query-field]','price')).then(()=>browser.fill('[name=reader-query-operator]','lte')).then(()=>browser.fill('[name=reader-query-value]',String(bound)));
    await undecidedStep('render the page again from its own controls',rerender);
    const restored=await undecidedStep('read the restored statement',read);
    await undecidedStep('inflate the stated count',()=>evaluate('(()=>{const s=document.querySelector("[data-undecided]");s.dataset.undecidedTotal=String(Number(s.dataset.undecidedTotal)+1);})()'));
    const inflatedCount=await evaluate('autoFEReader.verify().ok');
    await undecidedStep('render once more, then leave the page on the budget question',rerender);
    const final=await evaluate('(()=>{const s=document.querySelector("[data-undecided]");return {total:s?Number(s.dataset.undecidedTotal):null,verify:autoFEReader.verify().ok}})()');
    const status=answered.undecided!==null
      &&answered.undecided.total===unpriced.length
      &&JSON.stringify(answered.undecided.records)===JSON.stringify(unpriced)
      &&JSON.stringify(answered.undecided.fields)===JSON.stringify(['price'])
      &&leaked.length===0&&missing.length===0
      &&answered.verify===true
      &&withoutStatement===false
      &&restored.undecided!==null&&restored.undecided.total===unpriced.length
      &&inflatedCount===false
      &&final.verify===true&&final.total===unpriced.length;
    taskEvidence['state-what-a-bound-could-not-decide']={status:status?'passed':'failed',evidence:{bound,unpriced:unpriced.length,priced:priced.length,shown:answered.shown.length,leakedIntoAnswer:leaked,missingPriced:missing,statedTotal:answered.undecided?.total??null,statedRecords:answered.undecided?.records??null,statedFields:answered.undecided?.fields??null,verifiedWithStatement:answered.verify,verifiedWithoutStatement:withoutStatement,verifiedWithInflatedCount:inflatedCount,verifiedAfterRestore:final.verify,statementText:answered.undecided?.text??null,steps:undecidedSteps}};
  }catch(error){taskEvidence['state-what-a-bound-could-not-decide']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,300),steps:undecidedSteps}};}
  await browser.click('[data-reader-task=find-phone]');
  const actual=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,values:Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent]))}))');assert.equal(actual.length,54);
  // #1119: the quotation was compared to the source string verbatim, so a legitimate reword
  // ("￥9499 起" -> "起售价 ￥9499") failed while the number was intact. Name, series and the typed
  // price stay exact; the quotation must carry the same figure and currency, plus the source's
  // "起"/"未知" qualifier.
  const docCurrency=sourceDocumentCurrency([JSON.stringify(oracle)],[]);
  for(const product of oracle.catalog){const row=actual.find(r=>r.id===product.id);assert.equal(row.values.name,product.name);assert.equal(row.values.series,product.series);assert.equal(row.values.price,product.price===null?'未知':String(product.price));
    if(product.quotation==null)assert.equal(row.values.quotation,'未知');
    else{const want=sourceFiguresOf(product.quotation,'',docCurrency),have=sourceFiguresOf(row.values.quotation,'',docCurrency);for(const f of want)assert.ok(have.some(g=>g.unit===f.unit&&g.value===f.value),'quotation figure or currency changed: '+product.id+' expected '+f.unit+':'+f.value);if(product.quotation.includes('起'))assert.ok(row.values.quotation.includes('起'),'quotation lost its starting-price qualifier: '+product.id);}}
  check('all 54 source catalog identities retain series, actual reference starting price and unknown quotations');
  assert.equal(model.assets.length,59);assert.equal(await evaluate('document.querySelectorAll("[data-asset]").length'),54);await evaluate('globalThis.figure=document.querySelector("[data-asset]");globalThis.owner=figure.parentElement;const rows=document.querySelectorAll("[data-record]");rows[1].append(figure)');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('owner.append(figure)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('original product images are actually loaded; moving an unchanged image to another phone fails ownership verification');
  await browser.fill('[name=reader-query-field]','price');await browser.fill('[name=reader-query-operator]','lte');await browser.fill('[name=reader-query-value]','5000');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
  const budget=oracle.catalog.filter(p=>p.price!==null&&p.price<=5000).map(p=>p.id).sort();assert.deepEqual((await evaluate('autoFEReader.plan.records.map(r=>r.id)')).sort(),budget);assert.equal(budget.length,18);check('actual numeric control finds exactly the 18 source reference starting prices at or below CNY 5000, excluding unknowns');
  await evaluate('document.querySelector("[name=reader-query-operator]").value="gte"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.fill('[name=reader-query-operator]','lte');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
  await evaluate('globalThis.option=document.querySelector("[name=reader-query-operator] option[value=lte]");globalThis.optionLabel=option.textContent;option.textContent="不少于"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('option.textContent=optionLabel');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('unapplied numeric operators and reversed visible comparison meanings fail verification');
  await browser.fill('#reader-policy','analytical');assert.deepEqual(await evaluate('autoFEReader.plan.query'),{price:{lte:5000}});assert.equal(await evaluate('autoFEReader.verify().ok'),true);await browser.fill('[name=reader-query-value]','0');assert.equal(await evaluate('autoFEReader.plan.records.length'),0);assert.equal(await evaluate('autoFEReader.verify().ok'),true);await browser.click('[data-reader-clear-query]');assert.equal(await evaluate('autoFEReader.plan.records.length'),54);check('numeric conditions survive presentation changes; zero and clearing do not manufacture free or known prices');
  await browser.click('[data-reader-task=compare-phones]');const specs=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,values:Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent]))}))');assert.equal(specs.length,5);
  for(const product of oracle.comparisons){const row=specs.find(r=>r.id===product.id);assert.equal(row.values.battery,String(product.batteryTypicalMAh));assert.equal(row.values.wired,String(product.wiredMaxW));assert.equal(row.values.wireless,product.wirelessMaxW===null?'未知':String(product.wirelessMaxW));assert.equal(row.values.rear,product.specifications.cameratopIcon);assert.equal(row.values.front,product.specifications['front-cameratopIcon']);assert.equal(row.values.charging,product.specifications.poweradaptertopIcon);}
  check('five compared phones retain exact camera ownership, typical mAh and maximum W; unlisted wireless support remains unknown');
  assert.equal(await evaluate('Boolean(document.querySelector(".supporting-context:not([open]) [data-statement=source-qualifications]"))'),true);assert.equal(await evaluate('["reference-price","specification-limits"].every(id=>!document.querySelector("[data-statement="+id+"]").closest("details:not([open])"))'),true);await browser.click('.supporting-context summary');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('direct price and specification conditions remain open while full supporting source detail has a native reachable disclosure');
  await browser.fill('#reader-policy','reading');await evaluate('globalThis.a=document.querySelector("[data-record=mate90-pro-max] [data-property=battery]");globalThis.b=document.querySelector("[data-record=pura-x-view] [data-property=battery]");globalThis.saved=[a.textContent,b.textContent];a.textContent=saved[1];b.textContent=saved[0]');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.click('[data-reader-task=compare-phones]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('exchanging battery capacities fails despite preserving the same whole-page values');
  const observed=new Set();for(const task of model.tasks){await browser.click('[data-reader-task='+task.id+']');for(const target of await evaluate('[...document.querySelectorAll("[data-handoff-purpose]")].map(e=>e.href)'))observed.add(target);}assert.deepEqual([...observed].sort(),[...new Set(model.actions.map(a=>a.target))].sort());check('each modeled product continuation is reachable without asserting that checkout or purchase completed');

  // 购买指向必须来自真实原生点击的观测，而不是冻结页的静态 href。
  // 没有这条，模型与 DOM 互为镜像：两边同时写错也能全绿。
  const observedTargets=purchase.after.targets.map(t=>t.url);
  const purchasedName=purchase.before.product;
  const purchasedRecord=oracle.catalog.find(p=>p.name===purchasedName);
  assert.ok(purchasedRecord,'观测到的产品必须在冻结目录里');
  const staticHref=purchasedRecord.links.find(l=>l.label==='购买').target;
  // 先证明“静态 href 与真实点击去向确实不同”，否则这条判定没有信息量。
  assert.ok(observedTargets.includes(staticHref)===false,
    '静态 href 与真实点击去向相同：这条判定将退化为自比，需重新取证');
  const observedBuy=observedTargets.find(url=>new URL(url).hostname==='www.vmall.com');
  assert.ok(observedBuy,'观测记录里必须有真实点击后的商城目标');
  for(const action of model.actions.filter(a=>a.subject.record===purchasedRecord.id&&a.purpose==='购买')){
    assert.equal(action.target,observedBuy,'模型购买目标必须等于真实点击观测值');
    assert.equal(action.source,'observed-buy-target','购买目标只能引用观测来源，不能挂在冻结页静态链接下');
  }
  await browser.click('[data-reader-task=find-phone]');
  // 在页面定位该记录的“购买”链接；参数经 JSON 传入，避免嵌套引号。
  // 用 data-handoff-label 定位：可见文本带 " ↗" 后缀，按整段文本比对会取不到。
  const buyHref=(id,value)=>evaluate('(({id,value})=>{const record=document.querySelector(\'[data-record="\'+id+\'"]\');if(!record)return null;const link=[...record.querySelectorAll("[data-handoff-purpose]")].find(a=>a.querySelector("[data-handoff-label]")?.textContent.trim()==="购买");if(!link)return null;if(value===undefined)return link.href;const previous=link.getAttribute("href");link.setAttribute("href",value);return previous})('+JSON.stringify({id,value})+')');
  const domBuy=await buyHref(purchasedRecord.id);
  assert.equal(domBuy,observedBuy,'页面上的购买指向必须等于真实点击观测值');
  // 负对照：把购买指向改回冻结页静态 href，同一条判定必须变红。
  const restored=await buyHref(purchasedRecord.id,staticHref);
  assert.equal(restored,observedBuy);
  assert.equal(await evaluate('autoFEReader.verify().ok'),false,'改回静态 href 必须失败：否则这条判定不拦错误');
  await buyHref(purchasedRecord.id,observedBuy);
  assert.equal(await evaluate('autoFEReader.verify().ok'),true);
  check('the purchase destination comes from an actual native click, not from the frozen page href, and reverting it to the static href fails');
  // #1467: the count on screen must not read as "these are all the phones that qualify". 11 of the 54
  // source records state no reference price, so a budget question can decide neither way for them.
  // The expectation is re-derived from the FROZEN SOURCE (which records state a price), never from the
  // plan; the page is asked through its own control.
  {
    const unpricedFromSource=oracle.catalog.filter(p=>p.price===null).map(p=>p.id).sort();
    assert.ok(unpricedFromSource.length>0,'this check is meaningless if the source states every price');
    await browser.click('[data-reader-task=find-phone]');
    await browser.fill('[name=reader-query-field]','price');
    await browser.fill('[name=reader-query-operator]','lte');
    // A bound every STATED price satisfies, so without the statement the count would read as if the
    // phones with no price had been tried and failed.
    await browser.fill('[name=reader-query-value]','1000000');
    const readSection=()=>evaluate('(()=>{const s=document.querySelector("[data-undecided]");return s?{total:Number(s.dataset.undecidedTotal),fields:[...s.querySelectorAll("[data-undecided-field]")].map(e=>e.dataset.undecidedField),records:[...s.querySelectorAll("[data-undecided-record]")].map(e=>e.dataset.undecidedRecord).sort(),heading:s.querySelector("h3").textContent}:null})()');
    const section=await readSection();
    assert.ok(section,'the page does not tell the reader which phones were never compared');
    assert.equal(section.total,unpricedFromSource.length,'the stated count of un-compared phones disagrees with the frozen source');
    assert.deepEqual(section.records,unpricedFromSource,'the named un-compared phones disagree with the ones the source never prices');
    assert.deepEqual(section.fields,['price'],'the statement must name the quantity that was not stated');
    const planUndecided=await evaluate('autoFEReader.plan.undecided');
    assert.equal(planUndecided.total,unpricedFromSource.length);
    assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    // The other half of the judgement, and the reason this is not a "print a number" check: the answer
    // set did not move. Every priced phone under the bound is shown; no unpriced phone leaked in.
    const shown=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>r.dataset.record)');
    assert.deepEqual(shown.filter(id=>unpricedFromSource.includes(id)),[],'a phone with no stated price appeared inside a budget answer');
    assert.equal(shown.length,oracle.catalog.filter(p=>p.price!==null).length,'a priced phone is missing from a bound that admits every price');
    // RED ARM: delete the statement from the live delivered page. The same verification that just
    // passed must now fail -- otherwise the sentence could be removed and every check would stay green,
    // which is the worst kind of green this project has been bitten by before.
    await evaluate('document.querySelector("[data-undecided]").remove()');
    assert.equal(await evaluate('autoFEReader.verify().ok'),false,'removing the undecided statement must fail verification');
    // RED ARM 2: put it back with a count the answer does not support.
    await browser.click('[data-reader-task=compare-phones]');
    await browser.click('[data-reader-task=find-phone]');
    await browser.fill('[name=reader-query-field]','price');
    await browser.fill('[name=reader-query-operator]','lte');
    await browser.fill('[name=reader-query-value]','1000000');
    const restored=await readSection();
    assert.deepEqual(restored&&{total:restored.total,records:restored.records},{total:unpricedFromSource.length,records:unpricedFromSource},'a fresh render must restore the statement unchanged');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('(()=>{const s=document.querySelector("[data-undecided]");s.dataset.undecidedTotal=String(Number(s.dataset.undecidedTotal)+1);})()');
    assert.equal(await evaluate('autoFEReader.verify().ok'),false,'an inflated un-compared count must fail verification');
    check('a budget answer names the '+unpricedFromSource.length+' phones the source never prices as not compared, without letting one into the answer, and verification fails if that statement is removed or its count is changed');
    await browser.click('[data-reader-task=compare-phones]');
    await browser.click('[data-reader-task=find-phone]');
    await browser.fill('[name=reader-query-field]','price');
    await browser.fill('[name=reader-query-operator]','lte');
    await browser.fill('[name=reader-query-value]','5000');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await browser.click('[data-reader-clear-query]');
  }
  // Check 16 (#1119): independent figure/currency ownership over what a reader sees.
  {
    const unitsByConcept=Object.fromEntries((model.concepts??[]).map(c=>[c.id,Object.fromEntries((c.properties??[]).map(p=>[p.id,p.unit??'']))]));
    const conceptOf=Object.fromEntries((model.collections??[]).map(c=>[c.id,c.concept]));
    const seen=new Map();
    for(const task of model.tasks.map(t=>t.id)){
      await browser.click('[data-reader-task='+task+']');
      await evaluate('(()=>{for(const i of document.querySelectorAll("[data-reader-query-value]")){i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}));}})()');
      const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,label:(r.querySelector("[data-record-label]")??r).textContent,collection:r.closest("[data-collection-id]")?.dataset.collectionId??null,props:Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent]))}))');
      for(const r of rows)if(r.collection)seen.set(r.collection+'/'+r.id,r);
    }
    const records=[...seen.values()].filter(r=>conceptOf[r.collection]).map(r=>({id:r.collection+'/'+r.id,label:r.label,props:r.props,units:unitsByConcept[conceptOf[r.collection]]??{}}));
    const declaredUnits=(model.concepts??[]).flatMap(c=>(c.properties??[]).map(p=>p.unit??''));
    const result=sourceCheck(records,oracle,{declaredUnits});
    (globalThis.__sourceNumbers=globalThis.__sourceNumbers??[]).push({id:'source-numbers-owned-by-record',ok:result.ok,judged:result.judged,skipped:result.skipped,violations:result.violations.slice(0,20),violationsTotal:result.violations.length,documentCurrency:result.documentCurrency});
    check('record figures keep their source value and currency inside the frozen-source scope that owns the record ('+result.judged+' judged, '+result.violations.length+' violations)');
  }
}});
