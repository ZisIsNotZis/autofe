// Actual DOM and resource checks. A pass here does not pass the whole website.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {evaluateWebsitePassed} from '../../website-passed.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),report={gpu:'disabled',websitePassed:null,checks:[],scenarios:[],artifacts:{}};let browser,host,directory;
// #1206: the verdict is COMPUTED from this case's declared task face plus the per-task evidence this
// run actually produced. `websitePassed:null` above is "not computed yet", never a result. A task that
// this run does not exercise stays `unverified`, so it can only lower the verdict.
try{
  const progress=JSON.parse(await fs.readFile(path.join(root,'progress.json'),'utf8'));if(!progress.sources||!progress.artifacts)throw Error('Prototype has no current build evidence');
  report.sourceBuildSHA256=crypto.createHash('sha256').update(await fs.readFile(path.join(root,'progress.json'))).digest('hex');report.checkScriptSHA256=crypto.createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex');
  report.checkDependencies=Object.fromEntries(await Promise.all(['../../../semantic/test-browser.mjs','../../../semantic/cdp-http.mjs','../../../semantic/artifact-host.mjs','../../../semantic/http-listener.mjs'].map(async file=>[file,crypto.createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')])));report.node=process.version;
  for(const [file,hash]of Object.entries({...progress.sources,...progress.artifacts}))if(crypto.createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')!==hash)throw Error('Stale prototype: '+file);
  // Independent audit: read the frozen captured DOM directly. No source-oracle.json, no model self-claims.
  const frozenDOMFile='../../captures/linear-app-home/browser-2026-11-13T00-18-02-220Z/dom-1440.html';
  const frozenDOM=await fs.readFile(path.join(root,frozenDOMFile),'utf8');
  const decodeEntities=s=>s.replace(/&quot;/g,'"').replace(/&#x27;|&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&');
  const renderedText=decodeEntities(frozenDOM.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
  assert.ok(renderedText.length>5000,'Frozen captured DOM rendered implausibly short: '+renderedText.length);
  const frozenModel=JSON.parse(await fs.readFile(path.join(root,'model.json'),'utf8'));
  const absent=[];const need=(where,value)=>{if(typeof value!=='string'||!value||!renderedText.includes(value))absent.push(where)};
  for(const s of frozenModel.statements){need('statement '+s.id+' label',s.label);need('statement '+s.id+' text',s.text)}
  const releaseRecords=frozenModel.collections.find(c=>c.id==='product-releases').records;
  const monthName=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const longDate=iso=>{const d=new Date(iso+'T00:00:00Z');assert.ok(!Number.isNaN(d.valueOf()),'Bad release date '+iso);return monthName[d.getUTCMonth()]+' '+d.getUTCDate()+', '+d.getUTCFullYear()};
  for(const r of releaseRecords){need('release '+r.id+' title',r.values.title);need('release '+r.id+' summary',r.values.summary);need('release '+r.id+' date',longDate(r.values.date));assert.ok(frozenDOM.includes(r.values.date),'Release date not in captured DOM: '+r.id)}
  const feedbackRecords=frozenModel.collections.find(c=>c.id==='customer-feedback').records;
  for(const r of feedbackRecords){need('feedback '+r.id+' author',r.values.author);need('feedback '+r.id+' quote',r.values.quote);need('feedback '+r.id+' affiliation',r.values.affiliation)}
  assert.equal(feedbackRecords.length,3,'Customer feedback must be the 3 distinct voices in the captured DOM');
  assert.equal(new Set(feedbackRecords.map(r=>r.values.author)).size,3,'Customer feedback authors must be distinct');
  const hrefAttrs=new Set([...frozenDOM.matchAll(/href="([^"]+)"/g)].map(m=>m[1]));
  const normTarget=u=>u.replace(/\/+$/,'');const hrefSet=new Set([...hrefAttrs].map(normTarget));
  const unresolved=[];
  for(const a of frozenModel.actions){const t=normTarget(a.target);if(!hrefSet.has(t)&&!hrefSet.has(normTarget(t.replace('https://linear.app','')))&&!renderedText.includes(t))unresolved.push(a.id+' -> '+a.target)}
  assert.deepEqual(absent,[],'Model records absent from frozen captured DOM: '+absent.slice(0,8).join('; '));
  assert.deepEqual(unresolved,[],'Action targets absent from frozen captured DOM: '+unresolved.slice(0,8).join('; '));
  report.frozenDOM={file:frozenDOMFile,renderedTextChars:renderedText.length,statements:frozenModel.statements.length,releases:releaseRecords.length,feedback:feedbackRecords.length,actionTargets:new Set(frozenModel.actions.map(a=>normTarget(a.target))).size};
  report.checks.push({name:'every modelled statement, release, testimonial and action destination is present in the frozen captured DOM, read independently of source-oracle.json',ok:true});
  directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-prototype-http-'));
  const html=await fs.readFile(path.join(root,'prototype.html'));await fs.writeFile(path.join(directory,'lab.html'),html);await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify({files:{'lab.html':crypto.createHash('sha256').update(html).digest('hex')}}));
  host=await createArtifactHost({bundleRoot:directory});const response=await fetch(host.origin);assert.equal(response.status,200);report.delivery={transport:'HTTP',csp:response.headers.get('content-security-policy')};assert.ok(report.delivery.csp.includes("img-src 'self' data:"));
  browser=await launchBrowser();
  report.modelLabel=JSON.parse(await fs.readFile(path.join(root,'model.json'),'utf8')).label;const {send,evaluate,wait}=browser,check=name=>report.checks.push({name,ok:true});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.cspFailures=[];document.addEventListener("securitypolicyviolation",e=>cspFailures.push(e.violatedDirective));'});
  report.delivery.navigation=await send('Page.navigate',{url:host.origin},{timeout:30000});
  if(report.delivery.navigation.errorText)throw Error('HTTP reader navigation failed: '+report.delivery.navigation.errorText);
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('real source artifact loads and retains subject, text alternative and source');
  assert.equal(await evaluate('document.querySelector("[data-handoff=start-registration] a").getAttribute("href")'),'https://linear.app/signup');
  assert.equal(await evaluate('AUTOFE_READER.model.actions.find(a=>a.id==="start-registration").effect.kind'),'handoff');assert.ok((await evaluate('document.querySelector("[data-handoff=start-registration] [data-handoff-effect]").textContent')).includes('继续注册'));check('native external handoff retains destination and describes continuing registration at the provider');
  const src=await evaluate('document.querySelector("[data-asset] img").getAttribute("src")');
  await evaluate('document.querySelector("[data-asset]").style.display="none"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-asset]").style.display=""');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('a hidden business illustration is not accepted merely because its URL remains in the DOM');
  await evaluate('document.querySelector("[data-asset] img").setAttribute("src","data:image/png;base64,invalid")');assert.equal(await evaluate('autoFEReader.verify().ok'),false);
  await evaluate('document.querySelector("[data-asset] img").setAttribute("src",'+JSON.stringify(src)+')');await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('visible image substitution is rejected while its declared identity is unchanged');
  await evaluate('document.querySelector("[data-handoff=start-registration] a").href="https://example.org/wrong"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-handoff=start-registration] a").href="https://linear.app/signup"');check('wrong actual destination is rejected even with the original purpose text');
  await evaluate('globalThis.savedFigure=document.querySelector("[data-asset]");globalThis.figureOwner=savedFigure.parentElement;document.querySelector("#story-node-capability-1").append(savedFigure)');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('figureOwner.append(savedFigure)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('moving the same artifact to another business statement fails ownership verification');
  await evaluate('globalThis.recordAction=document.querySelector("[data-story-evidence=customer-feedback] [data-handoff]");globalThis.actionOwner=recordAction.parentElement;const rows=document.querySelectorAll("[data-story-evidence=customer-feedback] [data-record]");rows[1].append(recordAction)');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('actionOwner.append(recordAction)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('customer story destinations are owned by their actual quoted speaker record');
  const visibleTargets=new Set();
  for(const task of await evaluate('AUTOFE_READER.model.tasks.map(t=>t.id)')){
    await browser.click('[data-reader-task="'+task+'"]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    for(const href of await evaluate('[...document.querySelectorAll("[data-handoff-purpose]")].map(a=>a.getAttribute("href"))'))visibleTargets.add(href);
  }
  const expectedTargets=await evaluate('[...new Set(AUTOFE_READER.model.actions.map(a=>a.target))]');assert.deepEqual([...visibleTargets].sort(),expectedTargets.sort());check('every modeled destination is reachable through the appropriate user task');
  await browser.click('[data-reader-task=find-provider-resources]');const search=await evaluate('AUTOFE_READER.model.collections.find(c=>c.id==="provider-resources").records[0].values.name');await evaluate('document.querySelector("[name=reader-query-value]").focus()');await browser.fill('[name=reader-query-value]',search);
  assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.ok(await evaluate('autoFEReader.plan.records.length<autoFEReader.plan.collection.total'));assert.equal(await evaluate('document.activeElement===document.querySelector("[name=reader-query-value]")'),true);check('the lookup task has a working search that keeps keyboard focus while results update');
  await browser.fill('#reader-policy','analytical');assert.equal(await evaluate('document.querySelector("[name=reader-query-value]").value'),search);assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('changing presentation retains the actual search condition');
  await evaluate('document.querySelector("[name=reader-query-value]").value="unapplied-condition"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await browser.fill('[name=reader-query-value]','autofe-no-matching-resource-2026');assert.equal(await evaluate('autoFEReader.plan.records.length'),0);assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('Boolean(document.querySelector(".empty"))'),true);await browser.click('[data-reader-clear-query]');assert.equal(await evaluate('autoFEReader.plan.records.length===autoFEReader.plan.collection.total'),true);check('unapplied input is rejected; empty results and clearing remain honest and usable');
  for(const width of [390,1440,1920,2560])for(const mode of ['reading','analytical']){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width===390});await browser.fill('#reader-policy',mode);
    for(const task of await evaluate('AUTOFE_READER.model.tasks.map(t=>t.id)')){
      await browser.click('[data-reader-task="'+task+'"]');await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
      const result=await evaluate('({ok:autoFEReader.verify().ok,width:innerWidth,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,images:[...document.images].map(i=>({natural:i.naturalWidth,width:i.getBoundingClientRect().width}))})');assert.equal(result.ok,true);assert.equal(result.width,width);assert.ok(result.scroll<=result.client+1,JSON.stringify(result));assert.ok(result.images.every(i=>i.width<=i.natural+1),'Content images must not be enlarged');report.scenarios.push({width,mode,task});
    }
    await browser.click('[data-reader-task=evaluate-fit]');await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
    if(mode==='reading'&&[390,1440].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}),bytes=Buffer.from(shot.data,'base64'),file='prototype-'+width+'.png';await fs.writeFile(path.join(root,file),bytes);report.artifacts[file]=crypto.createHash('sha256').update(bytes).digest('hex');(report.snapshots??=[]).push({task:'evaluate-fit',title:await evaluate('autoFEReader.plan.task.purpose'),query:{},policy:mode,width,artifact:file,scene:'prototype'});}
  }
  assert.deepEqual(await evaluate('cspFailures'),[]);check('actual HTTP and content security policy allow the generated reader, source images and task transitions');
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));
  // #1206: the declared task face is a file in this case, not a constant. Its identity is recorded so
  // a stale face can be spotted later. Only the tasks this run actually drives get a status; anything
  // else stays `unverified` and therefore cannot pass.
  const faceBytes=await fs.readFile(path.join(root,'declared-tasks.json'));
  const face=JSON.parse(faceBytes.toString('utf8'));
  report.declaredTasksSHA256=crypto.createHash('sha256').update(faceBytes).digest('hex');
  // Each declared task is DRIVEN here, with reader actions only. A task's status comes from this run,
  // not from a side file: borrowing someone else's evidence would make the verdict unfalsifiable.
  const taskEvidence={};
  for(const task of face.tasks){
    try{
      if(task.id==='filter-resources-by-source-group'){
        await browser.click('[data-reader-task=find-provider-resources]');
        await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
        await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");s.value="group";s.dispatchEvent(new Event("change",{bubbles:true}))})()');
        await browser.fill('[name=reader-query-value]','Legal');
        const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({name:(r.querySelector("[data-property=name]")??{}).textContent?.trim()??null,group:(r.querySelector("[data-property=group]")??{}).textContent?.trim()??null}))');
        const status=await evaluate('(document.querySelector("[data-reader-query-status]")??{}).textContent??null');
        const ok=rows.length===5&&rows.every(r=>r.group==='Legal');
        taskEvidence[task.id]={status:ok?'passed':'failed',evidence:{rows:rows.length,names:rows.map(r=>r.name).sort(),status}};
      }else if(task.id==='open-entry-from-filtered-set'){
        // This task is about opening an entry FROM THE FILTERED RESULT. The negative arm caught a
        // version that passed while the filter had been cleared -- it was reading the full 40 rows,
        // so it would have gone green even when narrowing had failed. The filtered state is therefore
        // re-asserted here, and the destination must come from inside it.
        const seen=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({label:((r.querySelector("[data-record-label]")??{}).textContent??"").trim(),group:(r.querySelector("[data-property=group]")??{}).textContent?.trim()??null,href:(r.querySelector("a[href]")??{}).getAttribute?r.querySelector("a[href]").getAttribute("href"):null,hasRow:Boolean(r.querySelector("[data-record-label]")),hasProp:Boolean(r.querySelector("[data-property=group]")),hasLink:Boolean(r.querySelector("a[href]"))}))');
        const stillFiltered=seen.length===5&&seen.every(r=>r.group==='Legal');
        const dpa=seen.find(r=>r.label==='DPA');
        const ok=stillFiltered&&Boolean(dpa)&&dpa.href==='https://linear.app/dpa';
        taskEvidence[task.id]={status:ok?'passed':'failed',evidence:{filteredRows:seen.length,allLegal:seen.every(r=>r.group==='Legal'),href:dpa?.href??null,why:ok?null:(stillFiltered?'no DPA destination inside the filtered result':'the filtered result is not on screen any more, so this cannot be an entry opened from it')}};
      }else if(task.id==='collect-resources-for-two-groups'){
        // #1450: ONE field, TWO stated values. The source page's menu is grouped, and a reader comparing
        // what Linear ships as a product against what it ships as features needs both lists at once.
        // #1428's connector cannot say this -- it composes different FIELDS, not two values of one field.
        await browser.click('[data-reader-task=find-provider-resources]');
        await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
        await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");s.value="group";s.dispatchEvent(new Event("change",{bubbles:true}))})()');
        await browser.fill('[name=reader-query-value]','Product');
        const addValue=await evaluate('Boolean(document.querySelector("[data-reader-query-row] [data-reader-add-value]"))');
        if(!addValue)throw Error('the page offers no way to state a second value of the same field');
        await evaluate('document.querySelector("[data-reader-query-row] [data-reader-add-value]").click()');
        await browser.fill('[data-reader-extra-value]','Features');
        const stated=await evaluate('AUTOFE_READER.model.collections.find(c=>c.id==="provider-resources").records');
        const rows=await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({group:(r.querySelector("[data-property=group]")??{}).textContent?.trim()??null,reasons:[...r.querySelectorAll("[data-match-reason]")].map(el=>el.dataset.matchValue)}))');
        const expectFn=(g)=>stated.filter(r=>r.values.group===g).map(r=>r.id).sort();
        const expectedA=expectFn('Product'),expectedB=expectFn('Features');
        const foreign=stated.filter(r=>!['Product','Features'].includes(r.values.group)).length;
        const conditionRows=await evaluate('document.querySelectorAll("[data-reader-query-row]").length');
        const everyRowSaysWhy=rows.every(r=>r.reasons.some(v=>v==='Product'||v==='Features'));
        const ok=rows.length===expectedA.length+expectedB.length&&rows.every(r=>r.group==='Product'||r.group==='Features')&&conditionRows===1&&everyRowSaysWhy&&foreign>0;
        taskEvidence[task.id]={status:ok?'passed':'failed',evidence:{rows:rows.length,expected:expectedA.length+expectedB.length,productRows:expectedA.length,featureRows:expectedB.length,groupsOutsideTheTwoStated:foreign,conditionRows,everyRowSaysWhichGroup:everyRowSaysWhy}};
      }
    }catch(error){taskEvidence[task.id]={status:'failed',evidence:{error:String(error&&error.message||error).slice(0,200)}};}
    // Deliberately NOT clearing the query between tasks: the declared face is ordered, and
    // `open-entry-from-filtered-set` is defined on the state `filter-resources-by-source-group`
    // produces. Clearing here made task 2 read the full 40-row list and pass for the wrong reason.
  }
  const verdict=evaluateWebsitePassed(face.tasks,taskEvidence);
  report.websitePassed=verdict.websitePassed;report.taskVerdict={id:'website-passed',ok:verdict.websitePassed,reason:verdict.reason,counts:verdict.counts,rows:verdict.rows};
  report.checks.push({name:'the website verdict is computed from the declared task face, and unverified tasks cannot pass',ok:true,id:'website-passed',passed:verdict.counts.passed,failed:verdict.counts.failed,unverified:verdict.counts.unverified});
  // `ok` means "the checks in this file hold"; it is NOT the website verdict. Kept separate on purpose.
  report.ok=true;
  console.log(JSON.stringify({ok:report.ok,checks:report.checks.length,scenarios:report.scenarios.length,websitePassed:report.websitePassed,unverified:verdict.counts.unverified}));
}catch(error){report.ok=false;report.error=error.stack;throw error;}
finally{try{await browser?.close();await host?.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(root,'prototype-checks.json'),JSON.stringify(report,null,2)+'\n');if(directory){if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir())||!path.basename(directory).startsWith('autofe-prototype-http-'))throw Error('Unsafe cleanup');await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}}
