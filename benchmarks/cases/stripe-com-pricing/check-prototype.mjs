// Independently inspect source-owned financial facts in actual HTTP DOM output.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
// Numeric/currency ownership replaces verbatim source-wording comparison (#1119). Wording is free;
// figures and their currency are not.
import {check as sourceCheck, figuresOf as sourceFiguresOf, documentCurrency as sourceDocumentCurrency, directionConflicts as sourceDirectionConflicts, fieldSetEquality as sourceFieldSetEquality} from '../../source-numbers.mjs';
import {evaluateWebsitePassed} from '../../website-passed.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),report={ok:false,websitePassed:null,gpu:'disabled',checks:[],scenarios:[],artifacts:{}};let browser,host,directory;
try{
  const progressBytes=await fs.readFile(path.join(root,'progress.json')),progress=JSON.parse(progressBytes),oracle=JSON.parse(await fs.readFile(path.join(root,'source-oracle.json'),'utf8'));report.sourceBuildSHA256=hash(progressBytes);report.checkScriptSHA256=hash(await fs.readFile(fileURLToPath(import.meta.url)));report.node=process.version;
  report.checkDependencies=Object.fromEntries(await Promise.all(['../../../semantic/test-browser.mjs','../../../semantic/cdp-http.mjs','../../../semantic/artifact-host.mjs','../../../semantic/http-listener.mjs'].map(async file=>[file,hash(await fs.readFile(path.join(root,file)))])));
  const assertCurrent=async()=>{for(const [file,expected]of Object.entries({...progress.sources,...progress.artifacts}))assert.equal(hash(await fs.readFile(path.join(root,file))),expected,'Stale pricing prototype: '+file);assert.equal(hash(await fs.readFile(path.join(root,'progress.json'))),report.sourceBuildSHA256);};await assertCurrent();
  directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-pricing-http-'));const html=await fs.readFile(path.join(root,'prototype.html'));await fs.writeFile(path.join(directory,'lab.html'),html);await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));host=await createArtifactHost({bundleRoot:directory});
  browser=await launchBrowser();report.modelLabel=JSON.parse(await fs.readFile(path.join(root,'model.json'),'utf8')).label;const {send,evaluate,wait}=browser,check=name=>report.checks.push({name,ok:true});await send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.cspFailures=[];document.addEventListener("securitypolicyviolation",e=>cspFailures.push(e.violatedDirective));'});await send('Page.navigate',{url:host.origin});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
  const actual=await evaluate('Object.fromEntries([...document.querySelectorAll("[data-record]")].map(r=>[r.dataset.record,Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent]))]))');
  assert.equal(actual.standard.pricing,oracle.offers[0].rate+'，'+oracle.offers[0].basis);assert.equal(actual.custom.pricing,oracle.offers[1].sourceText.slice(oracle.offers[1].copy.length).trim());assert.notEqual(actual.custom.pricing,'0');check('actual offer comparison preserves source quotation, billing basis and negotiated rather than zero custom pricing');
  assert.equal(await evaluate('document.querySelector("[data-handoff=continue-standard] a").href'),oracle.offers[0].links[0].target);assert.equal(await evaluate('document.querySelector("[data-handoff=continue-custom] a").href'),oracle.offers[1].links[0].target);
  await evaluate('globalThis.savedTarget=document.querySelector("[data-handoff=continue-standard] a").href;document.querySelector("[data-handoff=continue-standard] a").href=document.querySelector("[data-handoff=continue-custom] a").href');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-handoff=continue-standard] a").href=savedTarget');check('registration and sales remain owned by their actual pricing approach');
  await browser.click('[data-reader-task=understand-pricing]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);const base=await evaluate('Object.fromEntries([...document.querySelectorAll("[data-collection-id=card-base-rates] [data-property]")].map(e=>[e.dataset.property,e.textContent]))');
  const quote=oracle.products.find(p=>p.label==='Payments').features.find(f=>f.label==='银行卡和数字钱包').prices[0],numbers=quote.amount.match(/[\d.]+/g).map(Number);assert.equal(Number(base.percent),numbers[0]);assert.equal(Number(base.fixed),numbers[1]);assert.equal(base.basis,quote.basis);assert.equal(base.quotation,quote.amount);assert.equal(await evaluate('AUTOFE_READER.model.sources[0].url'),oracle.url);check('percentage, fixed USD amount, successful domestic transaction basis and regional source survive actual rendering');
  assert.equal(await evaluate('[...document.querySelectorAll("[data-collection-id=card-base-rates] [data-property],[data-collection-id=card-surcharges] [data-property]")].every(e=>!e.closest("details:not([open])"))'),true);check('core fee terms are immediately readable rather than hidden behind closed detail panels');
  const surcharges=await evaluate('[...document.querySelectorAll("[data-collection-id=card-surcharges] [data-record]")].map(r=>Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent])))');for(const fee of quote.additionalCharges){const actual=surcharges.find(r=>r.condition===fee.condition);assert.ok(actual);assert.equal(Number(actual.percent),Number(fee.amount.match(/[\d.]+/)[0]));}check('each extra percentage retains its own applicability condition');
  await evaluate('globalThis.one=document.querySelector("[data-record=surcharge-1] [data-property=percent]");globalThis.two=document.querySelector("[data-record=surcharge-2] [data-property=percent]");globalThis.feePair=[one.textContent,two.textContent];one.textContent=feePair[1];two.textContent=feePair[0]');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('one.textContent=feePair[0];two.textContent=feePair[1]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('swapping two rates fails despite preserving the whole-page value bag');
  await evaluate('document.querySelector("[data-qualification-context=surcharges-qualify-base]").remove()');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.click('[data-reader-task=understand-pricing]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('base fees cannot silently lose their attached surcharge qualification');
  await browser.click('[data-reader-task=find-product]');await browser.fill('[name=reader-query-value]','Billing');assert.equal(await evaluate('autoFEReader.plan.records.length'),1);const hitStatus=await evaluate('(()=>{const e=document.querySelector("[data-reader-query-status]");return e?{text:e.textContent,visible:e.getClientRects().length>0}:null})()');assert.ok(hitStatus&&hitStatus.visible,'query status must be readable when results exist');assert.ok(hitStatus.text.startsWith('显示 1 /'),'query status must count the matching records');assert.ok(!hitStatus.text.includes('试试'),'a successful search must not suggest changing the term');assert.equal(await evaluate('autoFEReader.plan.records[0].id'),oracle.products.find(p=>p.label==='Billing').id);assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('product discovery is an actual searchable business task');
  await browser.click('[data-reader-task=find-product-fees]');await browser.fill('[name=reader-query-value]','Billing');const billing=oracle.products.find(p=>p.label==='Billing');assert.equal(await evaluate('autoFEReader.plan.records.length'),billing.features.length);assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('document.querySelectorAll("[data-reference-id]").length'),0);assert.ok((await evaluate('[...document.querySelectorAll("[data-reference-label]")].map(e=>e.textContent)')).every(x=>x==='Billing'));check('fee lookup resolves source product identity through its unambiguous business name without exposing internal IDs');
  await evaluate('document.querySelector("[data-reference-label]").textContent="Invoicing"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.click('[data-reader-task=find-product-fees]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('a wrong displayed product fails exact reference ownership even when raw IDs are not printed');
  await browser.click('[data-reader-task=compare-approaches]');await browser.click('[data-reader-task=understand-pricing]');await browser.click('[data-reader-task=find-product-fees]');let feeQuote;for(const product of oracle.products)for(const feature of product.features){const price=(feature.prices??[]).find(p=>String(p.basis).includes('ACH'));if(price)feeQuote={product,feature,price};}assert.ok(feeQuote,'source oracle still quotes an ACH direct debit fee');const feeTotal=oracle.products.reduce((n,p)=>n+p.features.length,0),continuation=feeQuote.feature.links.find(link=>link.kind==='continuation');assert.ok(continuation);
  await browser.fill('[name=reader-query-value]','ACH');assert.deepEqual(await evaluate('autoFEReader.plan.query'),{product:'ACH'});assert.equal(await evaluate('autoFEReader.plan.records.length'),0);assert.equal(await evaluate('autoFEReader.verify().ok'),true);const emptyText=await evaluate('document.querySelector(".empty")?.textContent?.replace(/\s+/g," ").trim()??null');assert.ok(emptyText&&emptyText.length>0,'searching the wrong field must show an explicit empty state');const missStatus=await evaluate('(()=>{const e=document.querySelector("[data-reader-query-status]");return e?{text:e.textContent,visible:e.getClientRects().length>0}:null})()');assert.ok(missStatus&&missStatus.visible,'an empty search must keep a readable aria-live status');assert.ok(missStatus.text.startsWith('显示 0 /'),'an empty search must count zero matches');// #1601: the empty hint now names the cause that applies. One stated condition can only be answered
// by changing that condition, so the hint must say so AND must not send the reader to the connector,
// which with a single condition cannot change anything.
 // #1733: the action is now named more precisely than "换一项" -- the page says the term is not one
 // the source holds, names the values it does hold, and offers them as buttons. The earlier phrasing
 // is replaced rather than kept because it was one wording of this intent, not a separate rule.
 assert.ok(/不是来源里出现过的写法/.test(missStatus.text),'an empty search must say the term is not one the source holds');
 const offeredValues=await evaluate('[...document.querySelectorAll("[data-reader-value-suggestions] [data-reader-query-value-choice]")].map(b=>b.textContent)');
 assert.ok(offeredValues.includes('Billing'),'an empty search must offer the values the field actually holds');
 // Every distinct product in the SOURCE must be offered -- no fewer (a reader is left guessing) and no
 // more (a value offered that the source does not hold would be invented). The count comes from the
 // gate's own oracle, not from the page: the filtered plan holds 0 rows here, so reading it would
 // make this assertion vacuous.
 const sourceProducts=new Set(oracle.products.map(p=>p.label));
 assert.equal(offeredValues.length,sourceProducts.size,'one button per distinct source product, and no others');
 for(const label of offeredValues)assert.ok(sourceProducts.has(label),'offered a product the source does not hold: '+label);
 assert.ok(!missStatus.text.includes('条件之间的关系'),'with one stated condition the connector is not the reader\u2019s fix and must not be offered as one');check('a business term absent from the product field shows an explicit empty state instead of silently looking complete');
  await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");s.value="pricing";s.dispatchEvent(new Event("change",{bubbles:true}));})()');assert.deepEqual(await evaluate('autoFEReader.plan.query'),{});assert.equal(await evaluate('document.querySelector("[name=reader-query-value]").value'),'');assert.equal(await evaluate('autoFEReader.plan.records.length'),feeTotal);check('switching the lookup field clears the stale term and restores the full source set');
  await browser.fill('[name=reader-query-value]','ACH');assert.deepEqual(await evaluate('autoFEReader.plan.query'),{pricing:'ACH'});const feeHits=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({pricing:r.querySelector("[data-property=pricing]").textContent,links:[...r.querySelectorAll("[data-handoff-purpose]")].map(a=>a.getAttribute("href"))}))'),normalFeeText=t=>String(t).replace(/\s/g,''),feeMatches=feeHits.filter(r=>normalFeeText(r.pricing).includes(normalFeeText(feeQuote.price.amount))&&normalFeeText(r.pricing).includes(normalFeeText(feeQuote.price.basis)));assert.equal(feeMatches.length,1,'exactly one source fee row quotes the ACH direct debit rate');const feeHit=feeMatches[0];
  // #1119: the cap used to be compared verbatim ("US$5.00 封顶"), which rejected `€5` and
  // `USD 5.00` alike -- it could not tell a rewrite from a currency swap. Compare figures instead.
  {const hitFigures=sourceFiguresOf(feeHit.pricing,'',sourceDocumentCurrency([JSON.stringify(oracle)],[]));
   for(const extra of feeQuote.price.additionalCharges??[])for(const f of sourceFiguresOf(extra.amount,'',sourceDocumentCurrency([JSON.stringify(oracle)],[])))assert.ok(hitFigures.some(g=>g.unit===f.unit&&g.value===f.value),'the ACH fee row keeps its source cap amount and currency: expected '+f.unit+':'+f.value);}assert.ok(feeHit.pricing.includes('ACH'));assert.ok(feeHit.links.includes(continuation.target),'the ACH fee row keeps its source continuation');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('a multi-step pricing journey can switch to the pricing field and find the exact ACH fee row with its quote and source continuation');
  const observedTargets=new Set();for(const task of await evaluate('AUTOFE_READER.model.tasks.map(t=>t.id)')){await browser.click('[data-reader-task='+task+']');for(const target of await evaluate('[...document.querySelectorAll("[data-handoff-purpose]")].map(a=>a.href)'))observedTargets.add(target);}assert.deepEqual([...observedTargets].sort(),[...new Set(await evaluate('AUTOFE_READER.model.actions.map(a=>a.target)'))].sort());check('modeled product and fee continuations are reachable in their respective user tasks');
  await browser.click('[data-reader-task=find-product-fees]');const displayed=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({label:r.querySelector("[data-record-label]").textContent,product:r.querySelector("[data-reference-label]").textContent,identity:r.querySelector("[data-reference-id]")?.textContent,pricing:r.querySelector("[data-property=pricing]").textContent}))'),normal=text=>text.replace(/\s/g,'');
  assert.equal(displayed.length,oracle.products.reduce((n,p)=>n+p.features.length,0));
  // #1119: these two assertions used to require the source's exact wording. `封顶`→`上限`, a split
// sentence or a synonym are equivalent business statements, so verbatim comparison rejected
// correct rewrites while a fabricated figure passed. They now compare figures and currency and
// ownership. The group-context assertion is left verbatim: it names a non-navigation condition
// whose wording is the fact.
const docCurrency=sourceDocumentCurrency([JSON.stringify(oracle)],[]);
for(const product of oracle.products)for(const feature of product.features){
  const rows=displayed.filter(r=>r.label===feature.label&&(r.identity?r.identity===product.id:r.product===product.label));assert.equal(rows.length,1,'Unambiguous source fee ownership');
  const text=normal(rows[0].pricing),rowFigures=sourceFiguresOf(text,'',docCurrency),has=(list,f)=>list.some(g=>g.unit===f.unit&&g.value===f.value);
  const scope=feature.description.startsWith(feature.label)?feature.description.slice(feature.label.length).trim():feature.description;
  for(const f of sourceFiguresOf(scope,'',docCurrency))assert.ok(has(rowFigures,f),'Lost service applicability figure: '+product.id+'/'+feature.label+' '+f.unit+':'+f.value);
  let terms=feature.priceText;for(const link of feature.links.filter(a=>a.kind==='continuation'))terms=terms.replaceAll(link.label,'');
  for(const f of sourceFiguresOf(terms.trim()||feature.priceText,'',docCurrency))assert.ok(has(rowFigures,f),'Lost fee clause, value or currency: '+product.id+'/'+feature.label+' '+f.unit+':'+f.value);
  const owned=sourceFiguresOf(JSON.stringify(feature)+'\n'+product.name+'\n'+(product.description??''),'',docCurrency);
  for(const f of rowFigures)assert.ok(has(owned,f),'Unattributed figure in a fee row: '+product.id+'/'+feature.label+' '+f.unit+':'+f.value);
  if(feature.groupContext&&feature.groupContext!=='更多功能'&&feature.groupContext!=='选择方案')assert.ok(text.includes(normal(feature.groupContext)),'Lost group applicability');}
  check('all 67 recognized source fee groups retain service scope, price clauses and non-navigation group conditions under the correct product');
  for(const width of [390,1440,1920,2560])for(const mode of ['reading','analytical'])for(const task of await evaluate('AUTOFE_READER.model.tasks.map(t=>t.id)')){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});await browser.fill('#reader-policy',mode);await browser.click('[data-reader-task='+task+']');assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);report.scenarios.push({width,mode,task});
    if(width>=900&&mode==='reading'&&task==='compare-approaches'){const positions=await evaluate('[...document.querySelectorAll(".dossier")].map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y}})');assert.ok(Math.abs(positions[0].y-positions[1].y)<1&&positions[0].x!==positions[1].x,'Comparable offers must actually align side by side');}
    if(mode==='reading'&&[390,1440].includes(width)&&['compare-approaches','understand-pricing'].includes(task)){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}),bytes=Buffer.from(shot.data,'base64'),file=(task==='compare-approaches'?'prototype-':'fees-')+width+'.png';await fs.writeFile(path.join(root,file),bytes);report.artifacts[file]=hash(bytes);(report.snapshots??=[]).push({task,title:await evaluate('autoFEReader.plan.task.purpose'),query:{},policy:mode,width,artifact:file,scene:task==='compare-approaches'?'prototype':'fees'});}
  }
  await browser.fill('#reader-policy','reading');await browser.click('[data-reader-task=find-product-fees]');await browser.fill('[name=reader-query-value]','Billing');
  for(const width of [390,1440]){await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}),bytes=Buffer.from(shot.data,'base64'),file='product-fees-'+width+'.png';await fs.writeFile(path.join(root,file),bytes);report.artifacts[file]=hash(bytes);(report.snapshots??=[]).push({task:'find-product-fees',title:await evaluate('autoFEReader.plan.task.purpose'),query:{product:'Billing'},policy:'reading',width,artifact:file,scene:'product-fees'});}
  // Check 16 (#1119): independent source-figure ownership over what a reader actually sees.
  // Additive: it reports its own id and its own pass/fail; `ok` and `websitePassed` are untouched.
  {
    // Read what the reader actually has on screen, and take only the unit declarations from the page model.
    const pageModel=await evaluate('AUTOFE_READER.model');
    const unitsByConcept=Object.fromEntries((pageModel.concepts??[]).map(c=>[c.id,Object.fromEntries((c.properties??[]).map(p=>[p.id,p.unit??'']))]));
    const conceptOf=Object.fromEntries((pageModel.collections??[]).map(c=>[c.id,c.concept]));
    // Walk every task with an empty query so no record is missed by whatever the previous
    // assertion happened to leave on screen (a measurement that skips a path reads as clean).
    const onScreen=new Map();
    for(const task of pageModel.tasks.map(t=>t.id)){
      await browser.click('[data-reader-task='+task+']');
      // Clear term values only. Setting the field selector to an empty value makes the page throw
      // `Unknown query field` (semantic/reader-query.mjs:52) -- that would be my bug, not the case's.
      await evaluate('(()=>{for(const i of document.querySelectorAll("[data-reader-query-value]")){i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}));}})()');
      const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,label:(r.querySelector("[data-record-label]")??r).textContent,collection:r.closest("[data-collection-id]")?.dataset.collectionId??null,props:Object.fromEntries([...r.querySelectorAll("[data-property]")].map(e=>[e.dataset.property,e.textContent]))}))');
      for(const r of rows)if(r.collection)onScreen.set(r.collection+'/'+r.id,r);
    }
    const records=[...onScreen.values()].filter(r=>conceptOf[r.collection]).map(r=>({id:r.collection+'/'+r.id,label:r.label,props:r.props,units:unitsByConcept[conceptOf[r.collection]]??{}}));
    const declaredUnits=(pageModel.concepts??[]).flatMap(c=>(c.properties??[]).map(p=>p.unit??''));
    const result=sourceCheck(records,oracle,{declaredUnits});
    report.sourceNumbers={id:'source-numbers-owned-by-record',ok:result.ok,judged:result.judged,skipped:result.skipped,violations:result.violations.slice(0,20),violationsTotal:result.violations.length,skipReasons:result.skipReasons.slice(0,20),documentCurrency:result.documentCurrency};
    report.checks.push({name:'record figures keep their source value and currency inside the frozen-source scope that owns the record',ok:result.ok,id:'source-numbers-owned-by-record',judged:result.judged,skipped:result.skipped,violations:result.violationsTotal});
  }
  // Check 17 (#1163): direction role of a bounded amount. Check 16 only asks whether a figure is in
  // the source; a cap turned into a floor keeps the same number and passes it. This check reads the
  // direction word that belongs to the figure (closed list, within a short window, not across
  // another figure) and compares the role the record asserts with the role the source asserts.
  // Additive like check 16: own id, own pass/fail, `ok` untouched.
  {
    await browser.click('[data-reader-task=find-product-fees]');
    // Search the pricing field, the same way the earlier ACH assertion reaches the row: the default
    // field is the product, and a pricing term typed there returns an honest empty set.
    await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");if(!s)throw Error("no query field selector");s.value="pricing";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await browser.fill('[name=reader-query-value]','ACH');
    // The row must be the record that OWNS the source fee, identified by its own label. Taking the
    // first row whose text merely mentions ACH picked a Treasury payout row instead, and that row
    // has no bounded amount, so the check read green on every arm -- a false green of the
    // wrong-subject kind, caught before it was reported.
    const wantedLabel=feeQuote.feature.label;
    const readBack=await evaluate('(()=>{const want='+JSON.stringify(wantedLabel)+';const rows=[...document.querySelectorAll("[data-record]")].map(x=>({id:x.dataset.record,label:(x.querySelector("[data-record-label]")??{textContent:""}).textContent.trim(),pricing:x.querySelector("[data-property=pricing]")?.textContent??null}));const r=rows.find(x=>x.label===want)??rows.find(x=>x.label.includes(want));return r?{id:r.id,pricing:r.pricing,label:r.label,seen:rows.length}:null})()');
    const sourceSide=(feeQuote.price.additionalCharges??[]).map(a=>a.amount).join(' ');
    const verdict=readBack?sourceDirectionConflicts(readBack.pricing,sourceSide):{conflicts:[],undirected:[]};
    assert.ok(readBack,'the ACH fee row is no longer on screen, so its direction role cannot be judged');
    assert.deepEqual(verdict.conflicts,[],'a bounded source amount changed direction: '+JSON.stringify(verdict.conflicts));
    // #1182: the source bounds this amount and the record does not say which way. That is not a
    // conflict, it is a lost qualifier -- the reader sees `US$5.00` and cannot tell whether it is a
    // ceiling or a floor. Reported separately from a conflict so the two failures stay legible.
    assert.deepEqual(verdict.undirected,[],'a bounded source amount lost its direction word: '+JSON.stringify(verdict.undirected));
    const ok=verdict.conflicts.length===0&&verdict.undirected.length===0;
    report.sourceDirection={id:'source-numbers-direction-role',ok,record:readBack?.id??null,readBack:readBack?.pricing??null,sourceSide,conflicts:verdict.conflicts,undirected:verdict.undirected};
    report.checks.push({name:'a source cap stays a cap in the record and is not turned into a floor, while rewording the cap itself stays free',ok,id:'source-numbers-direction-role',conflicts:verdict.conflicts.length,undirected:verdict.undirected.length});
  }
  // Check 18 (#1296): the DROPPED direction of check 16. Check 16 asks whether every figure a
  // record shows exists in the frozen-source scope that owns it -- containment, so it is blind to a
  // clause the record LOST while the source still states it. Measured before this was written: on
  // the ACH row, deleting the source's `US$5.00 封顶` left check 16 green and the reader unable to
  // tell what the cap was. This asks the equality question per field instead: the figure set the
  // record states for a fee row must EQUAL the figure set the frozen source states for that row.
  // The signature is (unit, value, direction role), so `5 working days` and `at least 5 working
  // days` are different facts. Wording, order, clause splitting and a re-spelled currency symbol
  // stay free: none of them changes what the number is said to mean.
  // Additive like checks 16 and 17: own id, own pass/fail, `ok` and `websitePassed` untouched.
  {
    await browser.click('[data-reader-task=find-product-fees]');
    await evaluate('(()=>{for(const i of document.querySelectorAll("[data-reader-query-value]")){i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}));}})()');
    const shown=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({label:(r.querySelector("[data-record-label]")??{textContent:""}).textContent.trim(),product:(r.querySelector("[data-property=product] [data-reference-label]")??{textContent:""}).textContent.trim(),pricing:(r.querySelector("[data-property=pricing]")??{textContent:""}).textContent}))');
    const rowCurrency=sourceDocumentCurrency([JSON.stringify(oracle)],[]);
    const fields=[],unread=[];
    for(const product of oracle.products)for(const feature of product.features){
      // The record that owns this source row, found by the row's OWN label plus its owning product:
      // matching on text alone picked a Treasury payout row in the check-17 work and read green on
      // the wrong subject.
      const rows=shown.filter(r=>r.label===feature.label&&(r.product===product.label||r.product===product.id));
      if(rows.length!==1){unread.push({product:product.id,label:feature.label,rows:rows.length});continue;}
      const scope=feature.description.startsWith(feature.label)?feature.description.slice(feature.label.length).trim():feature.description;
      let terms=feature.priceText;for(const link of feature.links.filter(a=>a.kind==='continuation'))terms=terms.replaceAll(link.label,'');
      fields.push({field:product.id+'/'+feature.label,record:rows[0].pricing,source:[scope,terms.trim()||feature.priceText].filter(Boolean).join('\n')});
    }
    assert.deepEqual(unread,[],'every frozen fee row must resolve to exactly one rendered record before its figure set can be compared: '+JSON.stringify(unread.slice(0,5)));
    const equality=sourceFieldSetEquality(fields,rowCurrency);
    // A field with no source figures states no obligation and is skipped by the rule itself; say how
    // many were actually compared so a green is not read as wider coverage than it is.
    report.fieldSetEquality={id:'source-figure-set-equality-per-field',ok:equality.ok,compared:equality.compared,unequal:equality.unequal.slice(0,20),unequalTotal:equality.unequal.length,documentCurrency:rowCurrency};
    report.checks.push({name:'each fee row states exactly the figures its frozen source states for that row, in both directions, with the direction word inside the figure identity',ok:equality.ok,id:'source-figure-set-equality-per-field',compared:equality.compared,unequal:equality.unequalTotal});
    // Measured the hard way: checks 16 and 17 above only RECORD `ok:false` and leave the run green,
    // so an arm that deleted `封顶` from a fee row still exited 0 and printed ok:true. A check that
    // can be red while the gate says the case passed is not a gate. This one asserts, so a fee row
    // whose figure set differs from its frozen source fails the case and names the field and figure.
    assert.equal(equality.ok,true,'a fee row states a different figure set than its frozen source: '+JSON.stringify(equality.unequal.slice(0,5)));
  }
  if(browser.exceptions.length)report.browserExceptions=browser.exceptions.slice(0,5).map(e=>JSON.stringify({message:e?.message??null,text:e?.text??null,stack:String(e?.stack??e).slice(0,300)}));
  assert.deepEqual(await evaluate('cspFailures'),[]);assert.equal(browser.exceptions.length,0);await assertCurrent();
  // #1221: drive this case's declared tasks here, with reader controls only, then compute the verdict.
  const faceBytes=await fs.readFile(path.join(root,'declared-tasks.json'));
  const face=JSON.parse(faceBytes.toString('utf8'));
  report.declaredTasksSHA256=hash(faceBytes);
  const taskEvidence={};
  {
    const setField=async label=>evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()===' + JSON.stringify(label) + ' || o.textContent.indexOf(' + JSON.stringify(label) + ')>=0);if(!o)throw Error("no query field: "+' + JSON.stringify(label) + ');s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.value})()');
    try{
      await browser.click('[data-reader-task=find-product-fees]');await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
      const field=await setField('产品');
      await browser.fill('[name=reader-query-value]','Billing');
      // `product` is a reference property: the page renders its LABEL in data-reference-label.
      const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({ref:(r.querySelector("[data-reference-label]")??{}).textContent?.trim()??null}))');
      const ok=rows.length>0&&rows.length<67&&rows.every(r=>r.ref==='Billing');
      taskEvidence['narrow-fees-to-one-product']={status:ok?'passed':'failed',evidence:{field,rows:rows.length,allBilling:rows.every(r=>r.ref==='Billing')}};
    }catch(error){taskEvidence['narrow-fees-to-one-product']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
    try{
      const field=await setField('收费与适用条件');
      await browser.fill('[name=reader-query-value]','ACH');
      const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({pricing:(r.querySelector("[data-property=pricing]")??{}).textContent??""}))');
      const ok=rows.length>0&&rows.every(r=>/ACH/i.test(r.pricing));
      taskEvidence['find-fee-rows-by-pricing-term']={status:ok?'passed':'failed',evidence:{field,rows:rows.length}};
    }catch(error){taskEvidence['find-fee-rows-by-pricing-term']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
    // #1416/#1420: the surcharge question, declared in its two separately measured strengths. The
    // expectation side is the frozen source's own wordings and percentages (from the oracle below),
    // never the model's record ids; the observation side is the page's own reader controls.
    const cardQuote=oracle.products.find(p=>p.label==='Payments').features.find(f=>f.label==='银行卡和数字钱包').prices[0];
    const setQueryRow=async(index,label,value)=>evaluate(`(()=>{const sels=[...document.querySelectorAll('[data-reader-query-field]')];const s=sels[${index}];
      const o=[...s.options].find(o=>o.textContent.trim()===${JSON.stringify(label)});if(!o)throw Error('no query field: '+${JSON.stringify(label)});
      s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));const v=[...document.querySelectorAll('[data-reader-query-value]')][${index}];
      v.value=${JSON.stringify(value)};v.dispatchEvent(new Event('input',{bubbles:true}));v.dispatchEvent(new Event('change',{bubbles:true}));return v.value})()`);
    const readSurchargeRows=()=>evaluate(`[...document.querySelectorAll('[data-record]')].map(r=>({condition:(r.querySelector('[data-property=condition]')??{}).textContent??null,
      percent:(r.querySelector('[data-property=percent]')??{}).textContent??null}))`);
    const clausePercent=clause=>Number(String(cardQuote.additionalCharges.find(c=>c.condition===clause).amount).replace(/[^\d.]/g,''));
    try{
      await browser.click('[data-reader-task=which-surcharges-apply]');
      const single={};
      for(const [i,clause]of ['适用于国际银行卡','如果需要货币兑换'].entries()){
        await setQueryRow(0,clause,'true');
        const rows=await readSurchargeRows();
        single[clause]={expectedPercent:clausePercent(clause),rows,ok:rows.length===1&&rows[0].condition===clause&&Number(rows[0].percent)===clausePercent(clause)};
      }
      const ok=Object.values(single).every(s=>s.ok);
      taskEvidence['which-surcharges-apply-to-one-condition']={status:ok?'passed':'failed',evidence:{single}};
    }catch(error){taskEvidence['which-surcharges-apply-to-one-condition']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
    try{
      // #1428: the combined transaction, asked with the page's own two condition rows AND the page's
      // own connector. Applicable = the surcharges whose own source clause is stated by this
      // transaction; the manually-keyed one is not. The connector is chosen by the reader here too;
      // this check never sets it in the model, so a page without the control fails this task.
      await browser.click('[data-reader-task=which-surcharges-apply]');
      await setQueryRow(0,'适用于国际银行卡','true');
      const addable=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');
      if(addable)await setQueryRow(1,'如果需要货币兑换','true');
      const defaultRows=(await readSurchargeRows()).length;
      const connectorBefore=await evaluate('(document.querySelector("[data-reader-query-match]")??{}).value??null');
      const chose=await evaluate('(()=>{const s=document.querySelector("[data-reader-query-match]");if(!s||s.disabled)return false;s.value="any";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
      const rows=await readSurchargeRows(),query=await evaluate('JSON.stringify(globalThis.autoFEReader.plan.query)');
      const wanted=['适用于国际银行卡','如果需要货币兑换'].map(c=>({condition:c,percent:clausePercent(c)}));
      // The default meaning must not have been softened: two conditions on one record still cannot
      // both hold, so before the reader chooses the answer is empty.
      const ok=addable&&chose&&defaultRows===0&&connectorBefore==='all'&&rows.length===wanted.length&&wanted.every(w=>rows.some(r=>r.condition===w.condition&&Number(r.percent)===w.percent));
      taskEvidence['charge-composition-for-a-stated-scenario']={status:ok?'passed':'failed',evidence:{twoConditionRows:addable,connectorOffered:connectorBefore,connectorChosen:chose,defaultRows,query,rows,wanted,why:ok?'with the reader choosing "either condition", exactly the two applicable surcharges came back and the untouched default still returned none':'stating both conditions and choosing "either condition" returned '+rows.length+' row(s) instead of the '+wanted.length+' applicable ones (default rows '+defaultRows+', connector offered '+JSON.stringify(connectorBefore)+')'}};
    }catch(error){taskEvidence['charge-composition-for-a-stated-scenario']={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,180)}};}
  }
  // Check 19 (#1489): the qualified base rate must reach the reader in the answer they asked for.
  // Measured before this was written: this very screen printed "2 / 3" with the two surcharges and
  // not one word of the rate they are added to, while two OTHER tasks on the same page printed it.
  // Per accept-charge-scenario.criteria.md 9.4, the expected figures come from the frozen source
  // (source-oracle.json), never from the model, and the check is driven by the page's own controls.
  {
    const quote19=oracle.products.find(p=>p.label==='Payments').features.find(f=>f.label==='银行卡和数字钱包').prices[0];
    const amountFigures=(quote19.amount.match(/[\d.]+/g)??[]).map(Number);
    assert.ok(amountFigures.length===2,'the frozen source still states a percentage and a fixed amount');
    const readComposed=()=>evaluate('(()=>{const s=document.querySelector("[data-composition]");if(!s)return null;return {id:s.dataset.composition,text:s.textContent,records:[...s.querySelectorAll("[data-composition-record]")].map(r=>r.dataset.compositionRecord),values:Object.fromEntries([...s.querySelectorAll("[data-composition-property]")].map(e=>[e.dataset.compositionProperty,e.textContent]))}})()');
    // The reader's own controls, driven the same way the declared-task block drives them. Declared
    // here rather than reused from that block: it is a separate scope, and an arm that silently
    // typed nothing would make every assertion below read green on an unchanged page.
    const stateRow=(index,label,value)=>evaluate(`(()=>{const sels=[...document.querySelectorAll('[data-reader-query-field]')];const s=sels[${index}];if(!s)throw Error('no query row '+${index});
      const o=[...s.options].find(o=>o.textContent.trim()===${JSON.stringify(label)});if(!o)throw Error('no query field: '+${JSON.stringify(label)});
      s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));const v=[...document.querySelectorAll('[data-reader-query-value]')][${index}];
      if(!v)throw Error('no value input '+${index});v.value=${JSON.stringify(value)};v.dispatchEvent(new Event('input',{bubbles:true}));v.dispatchEvent(new Event('change',{bubbles:true}));return v.value})()`);
    // Arms run on one task so the only difference between them is the condition the reader stated.
    const arms={};
    for(const [name,stating] of [['single',false],['combined',true]]){
      await browser.click('[data-reader-task=which-surcharges-apply]');
      await stateRow(0,'适用于国际银行卡','true');
      if(stating){
        const added=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');
        assert.equal(added,true,'the reader can state a second condition');
        await stateRow(1,'如果需要货币兑换','true');
        await evaluate('(()=>{const s=document.querySelector("[data-reader-query-match]");s.value="any";s.dispatchEvent(new Event("change",{bubbles:true}))})()');
      }
      const composed=await readComposed();
      const sectionText=String(composed?.text??'');
      // (a) the figures, (b) the billing basis -- both read off the screen, both from the frozen source.
      const hasPercent=amountFigures.length>0&&sectionText.includes(String(amountFigures[0])+'%');
      const hasFixed=amountFigures.length>1&&sectionText.includes('US$'+amountFigures[1].toFixed(2));
      const hasBasis=sectionText.includes(quote19.basis);
      // (c) deleting the section must break verification. Restored afterwards, and the restore is read
      // back too: an arm that leaves the page broken would make every later assertion pass vacuously.
      const removed=await evaluate('(()=>{const s=document.querySelector("[data-composition]");if(!s)return false;s.remove();return true})()');
      const verifyWithout=await evaluate('autoFEReader.verify().ok');
      await browser.click('[data-reader-task=which-surcharges-apply]');
      await stateRow(0,'适用于国际银行卡','true');
      if(stating){const b2=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');if(b2)await stateRow(1,'如果需要货币兑换','true');await evaluate('(()=>{const s=document.querySelector("[data-reader-query-match]");if(s){s.value="any";s.dispatchEvent(new Event("change",{bubbles:true}))}})()');}
      arms[name]={present:Boolean(composed),id:composed?.id??null,hasPercent,hasFixed,hasBasis,records:composed?.records??[],removable:removed,verifyWithout,verifyRestored:await evaluate('autoFEReader.verify().ok')};
    }
    // Red arm: raise the percentage ON THE PAGE. The model still holds the source figure, so this is
    // exactly the failure a "looks right" screenshot cannot catch. The number used is one the frozen
    // source does not state for this row.
    await browser.click('[data-reader-task=which-surcharges-apply]');
    const redArm=await evaluate('(()=>{const cell=document.querySelector("[data-composition-property=percent]");if(!cell)return {error:"no composed percent cell"};const before=cell.textContent;cell.textContent="9.9";const ok=autoFEReader.verify();return {before,after:cell.textContent,ok:ok.ok,error:ok.errors?.[0]?.message??null}})()');
    await browser.click('[data-reader-task=which-surcharges-apply]');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true,'the page must verify again once the red arm is undone');
    report.composition={id:'qualified-base-rate-reaches-the-answer',arms,redArm};
    // Every arm must carry the figure and its basis, or the section is only shown for one phrasing of
    // the question -- the reverse control 9.4 demanded, so "satisfies either" was not special-cased.
    for(const [name,arm] of Object.entries(arms)){
      assert.equal(arm.present,true,name+' arm: the qualified base rate is not in the answer at all');
      assert.equal(arm.id,'card-base-rates',name+' arm: a different collection reached the answer');
      assert.equal(arm.hasPercent,true,name+' arm: the source percentage is not on the screen ('+JSON.stringify(arm)+')');
      assert.equal(arm.hasFixed,true,name+' arm: the source fixed amount is not on the screen');
      assert.equal(arm.hasBasis,true,name+' arm: the billing basis the fee is charged on is not on the screen');
      assert.equal(arm.removable,true,name+' arm: the composed section is not actually removable (the arm measured nothing)');
      assert.equal(arm.verifyWithout,false,name+' arm: deleting the qualified base rate left verification green');
      assert.equal(arm.verifyRestored,true,name+' arm: the page did not come back after the delete arm');
    }
    assert.equal(redArm.ok,false,'a raised percentage on the composed base rate was not caught: '+JSON.stringify(redArm));
    assert.ok(/source value|composed/i.test(String(redArm.error)),'the red arm must fail on the composed value, not incidentally: '+JSON.stringify(redArm));
    report.checks.push({name:'the surcharges answer carries the base rate they are charged on, with its billing basis, and loses it when either the section or the figure is changed',ok:true,id:'qualified-base-rate-reaches-the-answer',arms:Object.keys(arms),redArmCaught:true});
  }
  // Check 20 (#1500): the composed section must say WHICH situation the reader is in. Measured before
  // this was written, on the delivered page: with the reader stating both conditions and the default
  // connector left alone the answer is 0 rows, and the section still headed itself "同时适用：基础
  // 手续费" above the source's DOMESTIC-card basis -- the empty answer and "the base rate still
  // applies" were said with one sentence. The figures stay (deleting them would be losing information,
  // not correcting a claim); what changes is that an empty answer no longer reads as a confirmation.
  {
    const read20=()=>evaluate('(()=>{const s=document.querySelector("[data-composition]");if(!s)return null;return {answered:s.dataset.compositionAnswered??null,title:(s.querySelector("[data-composition-title]")??{}).textContent??null,note:(s.querySelector("[data-composition-note]")??{}).textContent??null,text:s.textContent,rows:document.querySelectorAll("[data-record]").length}})()');
    const setRow=async(index,label,value)=>evaluate(`(()=>{const s=[...document.querySelectorAll('[data-reader-query-field]')][${index}];if(!s)throw Error('no query row '+${index});const o=[...s.options].find(o=>o.textContent.trim()===${JSON.stringify(label)});if(!o)throw Error('no query field '+${JSON.stringify(label)});s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));const v=[...document.querySelectorAll('[data-reader-query-value]')][${index}];if(!v)throw Error('no value input '+${index});v.value=${JSON.stringify(value)};v.dispatchEvent(new Event('input',{bubbles:true}));v.dispatchEvent(new Event('change',{bubbles:true}));return v.value})()`);
    // The zero-row arm: both conditions stated, the connector left at its default. No surcharge can
    // satisfy both at once, so this is the empty answer the defect showed up on.
    await browser.click('[data-reader-task=which-surcharges-apply]');
    await setRow(0,'适用于国际银行卡','true');
    const added0=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');
    assert.equal(added0,true,'the reader can state a second condition, so the zero-row arm is reachable');
    await setRow(1,'如果需要货币兑换','true');
    const blank=await read20();
    assert.equal(blank.rows,0,'this arm must be the empty answer, not a smaller one');
    assert.equal(blank.answered,'0','the section must state that the query above matched nothing');
    // ... and the information is still there: the correction may not be "hide or drop the base rate".
    assert.ok(String(blank.text).includes('2.9'),'the source percentage is still on the page in the empty-answer arm');
    assert.ok(String(blank.text).includes('US$0.30'),'the source fixed amount is still on the page in the empty-answer arm');
    assert.ok(String(blank.text).includes('每笔成功的国内银行卡交易'),'the billing basis is still on the page: the fix is not a deletion');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true,'the delivered page verifies in the empty-answer arm');
    // The same section on a non-empty answer, so the two situations can be compared on one screen.
    const chose20=await evaluate('(()=>{const s=document.querySelector("[data-reader-query-match]");if(!s||s.disabled)return false;s.value="any";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
    assert.equal(chose20,true,'the connector is available, so the non-empty arm is reachable too');
    const matched=await read20();
    assert.ok(matched.rows>0,'the non-empty arm is genuinely non-empty');
    assert.equal(matched.answered,String(matched.rows),'the section states the number of rows actually on the screen');
    // One sentence cannot serve both. This is the property the old wording violated.
    assert.notEqual(blank.title,matched.title,'an empty answer and a matched one must not be headed by the same words');
    assert.notEqual(blank.note,matched.note,'nor explained by the same sentence');
    assert.ok(!/同时适用|Also applies/.test(String(blank.title)),'the empty-answer heading must not say the composed records apply: '+blank.title);
    assert.ok(String(blank.title).includes('基础手续费'),'the heading still names the composed collection by its own source label');
    assert.ok(/没命中|没有命中|未命中|matched none|none of/i.test(String(blank.note)),'the empty-answer note must say the query above selected nothing: '+blank.note);
    assert.ok(/来源|source/i.test(String(blank.note)),'the note must say which part is the source\u2019s own wording');
    // #1509: where the SOURCE puts the base rate is a fact about the source, not about how many rows
    // matched. One assertion over both arms: both must describe the source's layout the same way, and
    // neither may describe it as "somewhere else" -- which is what the empty-answer copy said while
    // the same frozen paragraph has the quote and the conditions in one price block.
    for(const [name,arm] of Object.entries({blank,matched})){
      const words=String(arm.title)+' '+String(arm.note);
      assert.ok(/同一价格段|same price block/.test(words),name+' arm must say where the source puts the base rate, using the shared phrase: '+words);
      assert.ok(!/(另一处|另单列|单独列出|separately|a separate place|elsewhere)/i.test(words),name+' arm must not claim the source lists the base rate elsewhere: '+words);
    }
    // Neither arm may read as a computed total: the frozen source states no combined rate (E3), and
    // "same screen" is not evidence that the page worked the addition out.
    for(const [name,arm] of Object.entries({blank,matched})){
      const shown=new Set(String(arm.text).match(/\d+(\.\d+)?\s*%/g)??[]);
      assert.deepEqual([...shown].sort(),['1%','1.5%','2.9%'].filter(p=>[...shown].includes(p)).sort(),name+' arm: the composed section states a percentage the frozen source does not (any sum would show up here)');
      assert.ok(!/合计|总计|总费率|最终费率|total rate|your rate is/i.test(String(arm.text)),name+' arm: the section must not present a combined rate');
    }
    // RED ARM: put the old wording back, on the live page, in the empty-answer state. This is the
    // reproduction of the defect, and it is also what proves the wording is pinned by verification
    // rather than only looked at by a human.
    const revertTitle=await evaluate(`(()=>{const t=document.querySelector('[data-composition-title]');const before=t.textContent;t.textContent=${JSON.stringify('同时适用：基础手续费')};const v=autoFEReader.verify();return {before,after:t.textContent,ok:v.ok,error:v.errors?.[0]?.message??null}})()`);
    await browser.click('[data-reader-task=which-surcharges-apply]');
    await setRow(0,'适用于国际银行卡','true');
    const a2=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');if(a2)await setRow(1,'如果需要货币兑换','true');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true,'the page comes back after the revert arm');
    assert.equal(revertTitle.ok,false,'the old "同时适用" heading in an empty answer was not caught: '+JSON.stringify(revertTitle));
    assert.ok(/heading|qualification/i.test(String(revertTitle.error)),'the revert must fail on the composed heading, not incidentally: '+JSON.stringify(revertTitle));
    // Second arm: the section must not be able to claim a row count the answer does not show.
    const lyingCount=await evaluate('(()=>{const s=document.querySelector("[data-composition]");const before=s.dataset.compositionAnswered;s.dataset.compositionAnswered="2";const v=autoFEReader.verify();return {before,after:s.dataset.compositionAnswered,ok:v.ok,error:v.errors?.[0]?.message??null}})()');
    await browser.click('[data-reader-task=which-surcharges-apply]');
    await setRow(0,'适用于国际银行卡','true');
    const a3=await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled){b.click();return true}return false})()');if(a3)await setRow(1,'如果需要货币兑换','true');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true,'the page comes back after the count arm');
    assert.equal(lyingCount.ok,false,'a composed section describing a different number of matched rows than the answer shows was not caught: '+JSON.stringify(lyingCount));
    report.compositionWording={id:'composed-section-says-which-situation',blank:{answered:blank.answered,title:blank.title,note:blank.note},matched:{answered:matched.answered,title:matched.title,note:matched.note},revertTitle,lyingCount};
    report.checks.push({name:'the composed base rate says whether the query above matched anything, keeps the source figures either way, and fails verification when the old "also applies" heading comes back',ok:true,id:'composed-section-says-which-situation',arms:['zero-row','matched'],redArms:['revert-heading','false-count']});
  }
  const verdict=evaluateWebsitePassed(face.tasks,taskEvidence);
  report.websitePassed=verdict.websitePassed;report.taskVerdict={id:'website-passed',ok:verdict.websitePassed,reason:verdict.reason,counts:verdict.counts,rows:verdict.rows};
  report.checks.push({name:'the website verdict is computed from the declared task face, and unverified tasks cannot pass',ok:true,id:'website-passed',passed:verdict.counts.passed,failed:verdict.counts.failed,unverified:verdict.counts.unverified});
  report.ok=true;console.log(JSON.stringify({ok:true,checks:report.checks.length,scenarios:report.scenarios.length,websitePassed:report.websitePassed,unverified:verdict.counts.unverified}));
}catch(error){report.error=error.stack;throw error;}finally{
  try{await browser?.close();await host?.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(root,'prototype-checks.json'),JSON.stringify(report,null,2)+'\n');
  if(directory){if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir())||!path.basename(directory).startsWith('autofe-pricing-http-'))throw Error('Unsafe cleanup');await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}
