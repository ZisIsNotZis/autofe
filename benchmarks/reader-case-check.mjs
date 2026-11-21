// Shared evidence harness. Source-specific business assertions stay in case files.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {evaluateWebsitePassed} from './website-passed.mjs';
import {launchBrowser} from '../semantic/test-browser.mjs';
import {createArtifactHost} from '../semantic/artifact-host.mjs';
const benchmark=path.dirname(fileURLToPath(import.meta.url)),digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export async function checkReaderCase({directory,script,inspect,scenes,declaredTasks=null,declaredTasksBytes=null,taskEvidence=null}){
  // #1212: `websitePassed` is COMPUTED, never hard-coded. `null` means "not computed yet".
  const report={ok:false,websitePassed:null,gpu:'disabled',checks:[],scenarios:[],artifacts:{},snapshots:[],node:process.version};let browser,host,temporary;
  try{
    const progressBytes=await fs.readFile(path.join(directory,'progress.json')),progress=JSON.parse(progressBytes),model=JSON.parse(await fs.readFile(path.join(directory,'model.json'),'utf8'));report.sourceBuildSHA256=digest(progressBytes);report.checkScriptSHA256=digest(await fs.readFile(fileURLToPath(script)));report.modelLabel=model.label;
    const dependencies=[fileURLToPath(import.meta.url),...['test-browser.mjs','cdp-http.mjs','artifact-host.mjs','http-listener.mjs'].map(file=>path.resolve(benchmark,'../semantic',file))];report.checkDependencies=Object.fromEntries(await Promise.all(dependencies.map(async file=>[path.relative(directory,file),digest(await fs.readFile(file))])));
    const assertCurrent=async()=>{for(const [file,expected]of Object.entries({...progress.sources,...progress.artifacts}))assert.equal(digest(await fs.readFile(path.join(directory,file))),expected,'Stale reader case: '+file);assert.equal(digest(await fs.readFile(path.join(directory,'progress.json'))),report.sourceBuildSHA256);};await assertCurrent();
    temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-case-http-'));const html=await fs.readFile(path.join(directory,'prototype.html'));await fs.writeFile(path.join(temporary,'lab.html'),html);await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':digest(html)}}));host=await createArtifactHost({bundleRoot:temporary});
    browser=await launchBrowser();const {send,evaluate,wait}=browser,check=name=>report.checks.push({name,ok:true});await send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.cspFailures=[];document.addEventListener("securitypolicyviolation",e=>cspFailures.push(e.violatedDirective));'});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:host.origin});await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
    const contextDigest=digest(JSON.stringify(await evaluate('AUTOFE_READER.context'))),chooseTask=async id=>{if(model.tasks.length>1)await evaluate('(()=>{const button=[...document.querySelectorAll("[data-reader-task]")].find(b=>b.dataset.readerTask==='+JSON.stringify(id)+');if(!button)throw Error("Missing task control");button.click()})()');};
    assert.equal(await evaluate('autoFEReader.verify().ok'),true);await inspect?.({browser,model,progress,report,check});
    for(const width of [390,1440,1920,2560])for(const policy of ['reading','analytical'])for(const task of model.tasks){
      await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});await browser.fill('#reader-policy',policy);
      await chooseTask(task.id);
      await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');const state=await evaluate('({valid:autoFEReader.verify(),task:autoFEReader.plan.task.id,viewport:innerWidth,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,upscaled:[...document.images].some(i=>i.getBoundingClientRect().width>i.naturalWidth+1)})');assert.equal(state.valid.ok,true,JSON.stringify(state.valid));assert.equal(state.task,task.id);assert.equal(state.viewport,width);assert.equal(state.overflow,false);assert.equal(state.upscaled,false);report.scenarios.push({width,policy,task:task.id});
    }
    for(const scene of scenes??model.tasks.map((task,index)=>({id:'view-'+index,task:task.id}))){
      assert.match(scene.id,/^[a-z][a-z0-9-]*$/);assert.ok(model.tasks.some(t=>t.id===scene.task));assert.ok(Object.keys(scene.query??{}).length<=1,'Reader query currently supports one attribute');
      for(const width of [390,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});await browser.fill('#reader-policy','reading');await chooseTask(scene.task);
        for(const [field,value]of Object.entries(scene.query??{})){await browser.fill('[name=reader-query-field]',field);if(value&&typeof value==='object'){const [[operator,bound]]=Object.entries(value);await browser.fill('[name=reader-query-operator]',operator);await browser.fill('[name=reader-query-value]',String(bound));}else await browser.fill('[name=reader-query-value]',String(value));}
        await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}),bytes=Buffer.from(shot.data,'base64'),file=scene.id+'-'+width+'.png';await fs.writeFile(path.join(directory,file),bytes);report.artifacts[file]=digest(bytes);const observed=await evaluate('({task:autoFEReader.plan.task.id,title:autoFEReader.plan.task.purpose,query:autoFEReader.plan.query})');assert.equal(observed.task,scene.task);assert.deepEqual(observed.query,scene.query??{},'Captured view must apply its intended business condition');report.snapshots.push({...observed,policy:'reading',width,artifact:file,scene:scene.id});if(scene.preview){await evaluate('scrollTo(0,0)');const preview=Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'),previewFile=scene.id+'-'+width+'-viewport.png';await fs.writeFile(path.join(directory,previewFile),preview);report.artifacts[previewFile]=digest(preview);(report.previews??=[]).push({...observed,width,artifact:previewFile});}
      }
    }
    assert.equal(digest(JSON.stringify(await evaluate('AUTOFE_READER.model'))),digest(JSON.stringify(model)),'Changing query or presentation mutated business knowledge');assert.equal(digest(JSON.stringify(await evaluate('AUTOFE_READER.context'))),contextDigest,'View changes mutated the verified resource transport');assert.deepEqual(await evaluate('cspFailures'),[]);assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));await assertCurrent();check('actual HTTP/CSP, cross-device tasks and presentation changes preserve immutable business knowledge');report.ok=true;
  }catch(error){report.error=error.stack;throw error;}finally{
    try{await browser?.close();await host?.close();if(temporary){if(path.dirname(path.resolve(temporary))!==path.resolve(os.tmpdir())||!path.basename(temporary).startsWith('autofe-case-http-'))throw Error('Unsafe cleanup');await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}
    // #1212: the verdict is computed HERE, inside `finally`, BEFORE the report is written. An earlier
    // version computed it after this block: the console said `websitePassed:true` while the file on
    // disk still said `null`. A printed result and a persisted result that disagree is its own defect.
    const face=declaredTasks;
    const verdict=face&&Array.isArray(face.tasks)&&face.tasks.length
      ? evaluateWebsitePassed(face.tasks,taskEvidence??{})
      : {websitePassed:false,rows:[],counts:{total:0,passed:0,failed:0,unverified:0},reason:'no declared task face for this case, so there is nothing that could be verified'};
    report.websitePassed=verdict.websitePassed;report.taskVerdict={id:'website-passed',ok:verdict.websitePassed,reason:verdict.reason,counts:verdict.counts,rows:verdict.rows};
    report.checks.push({name:'the website verdict is computed from the declared task face, and unverified tasks cannot pass',ok:true,id:'website-passed',passed:verdict.counts.passed,failed:verdict.counts.failed,unverified:verdict.counts.unverified});
    // #1225: record the digest of the FILE BYTES, not of a re-serialised object. Hashing the object
    // produced a digest the exhibit could never reproduce from the file on disk, so a case that had
    // committed a declared face looked permanently tampered.
    if(face&&Array.isArray(face.tasks)&&face.tasks.length)report.declaredTasksSHA256=declaredTasksBytes?digest(declaredTasksBytes):null;
    // #1235: `status` says whether the run REACHED its checks at all. It is derived here, at write time,
    // so it survives a re-run instead of being a hand-stamped annotation. Additive only: it never feeds
    // `ok`, `websitePassed` or `checks[]`.
    report.status=report.error?'did-not-run':'ran';
    await fs.writeFile(path.join(directory,'prototype-checks.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({ok:report.ok,checks:report.checks.length,scenarios:report.scenarios.length,websitePassed:report.websitePassed,unverified:verdict.counts.unverified,verdictReason:verdict.reason}));
  }
  return report;
}
