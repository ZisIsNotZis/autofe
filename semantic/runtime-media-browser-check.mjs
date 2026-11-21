// Existing source models through the shared dynamic HTTP reader. No frontend
// source-specific behavior or new business constructs are added for this check.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createApp} from './workflow/server.mjs';
import {createReadOnlyDomain} from './workflow/read-only-domain.mjs';
import {launchBrowser} from './test-browser.mjs';
if(process.argv.includes('--baseline'))throw Error('The previous runtime-media baseline is frozen; run the current checker without --baseline.');
const root=path.dirname(fileURLToPath(import.meta.url)),baseline=process.argv.includes('--baseline'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-runtime-media-')),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),
// Screenshots are ILLUSTRATIONS, not identity. Screenshot bytes are not reproducible across runs
// (sspai-com-post-102392-390.png has been observed with two different digests for the same source),
// so they are recorded under `illustrations` with that note and never under `artifacts`. Demoting
// them changes no verdict: nothing in this file, in verify.mjs or in build-release.mjs ever gated
// `ok` on a screenshot digest.
report={ok:false,gpu:'disabled',websitePassed:null,checks:[],scenarios:[],artifacts:{},illustrations:{},sources:{}};
const evidence=path.join(root,'evidence',baseline?'failures/runtime-media-before-2026-11-13':'runtime-media');const ILLUSTRATION_NOTE='示意件，不进身份链：同一份来源两次渲出的截图字节可以不同，此摘要只描述这一张图，不能当作来源或产物的身份。';let browser,app,mediaProbe;
const inputFiles=['runtime-media-browser-check.mjs','workflow/read-only-domain.mjs','workflow/server.mjs','workflow/reading-client.mjs','workflow/runtime-artifacts.mjs','workflow/reader.html','workflow/reader-runtime.css','artifacts.mjs','inline-json.mjs','resources.mjs','core.mjs','reader-query.mjs','projection.mjs','discourse-projection.mjs','test-browser.mjs','cdp-http.mjs','reader.css','lab/style.css','temporal.mjs','http-listener.mjs','workflow/contract.mjs','workflow/command-renderer.mjs','workflow/instant-input.mjs','workflow/rules.mjs','workflow/store.mjs','workflow/protocol.mjs'];
async function fingerprint(){return Object.fromEntries(await Promise.all(inputFiles.map(async file=>[file,hash(await fs.readFile(path.join(root,file)))])));}
try{
  await fs.mkdir(evidence,{recursive:true});browser=await launchBrowser();await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.cspFailures=[];document.addEventListener("securitypolicyviolation",e=>cspFailures.push(e.violatedDirective));'});
  for(const name of ['sspai-com-post-102392','huawei-cn-consumer-phones']){
    const caseRoot=path.resolve(root,'../benchmarks/cases',name),modelBytes=await fs.readFile(path.join(caseRoot,'model.json')),knowledge=JSON.parse(modelBytes),progress=JSON.parse(await fs.readFile(path.join(caseRoot,'progress.json')));
    // Existing source-bound build must still be current; this is not a new oracle.
    for(const [file,expected]of Object.entries({...progress.sources,...progress.artifacts}))assert.equal(hash(await fs.readFile(path.resolve(caseRoot,file))),expected,'Stale source case: '+name+'/'+file);
    inputFiles.push(path.relative(root,path.join(caseRoot,'model.json')));
    const contentDirectory=path.resolve(root,'../benchmarks/artifacts');
    for(const a of knowledge.assets){const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[a.mediaType];inputFiles.push(path.relative(root,path.join(contentDirectory,a.uri.slice(7)+'.'+extension)));}
    Object.assign(report.sources,await fingerprint());
    app=await createApp({directory:path.join(directory,name),domain:createReadOnlyDomain(knowledge),presentation:'reader',contentDirectory});
    if(name==='sspai-com-post-102392')mediaProbe=await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.mediaFault="bytes";globalThis.nativeFetch=fetch;globalThis.fetch=async(...args)=>{const response=await nativeFetch(...args);if(typeof args[0]==="string"&&args[0].startsWith("/artifacts/")&&mediaFault){const fault=mediaFault;mediaFault=null;if(fault==="bytes"){globalThis.mediaHeld=true;await new Promise(resolve=>globalThis.releaseMedia=resolve);}if(fault==="missing")return new Response("unavailable",{status:404});const bytes=new Uint8Array(await response.arrayBuffer());bytes[0]^=1;return new Response(bytes,{status:200,headers:response.headers});}return response;};'});
    await browser.send('Page.navigate',{url:app.origin});if(mediaProbe){await browser.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:mediaProbe.identifier});mediaProbe=null;}
    if(baseline){
      await browser.wait('document.querySelector("#notice").textContent.includes("素材传输尚未接通")');report.observation=await browser.evaluate('({notice:document.querySelector("#notice").textContent,images:document.images.length,hasModel:Boolean(runtimeReader.model)})');assert.equal(report.observation.hasModel,false);assert.equal(report.observation.images,0);await fs.copyFile(path.join(root,'workflow/reading-client.mjs'),path.join(evidence,'reading-client-before.mjs'));report.ok=true;break;
    }
    await browser.wait('Boolean(globalThis.runtimeReader)',{timeout:30000});
    if(name==='sspai-com-post-102392'){
      await browser.wait('globalThis.mediaHeld===true');assert.equal(await browser.evaluate('document.querySelector("#actor").disabled&&document.querySelector("#refresh").disabled'),true);await browser.evaluate('releaseMedia()');report.checks.push({name:'initial resource preparation locks identity and refresh until the view is ready',ok:true});
      await browser.wait('document.querySelector("#notice").textContent.includes("字节与声明身份不符")');assert.equal(await browser.evaluate('Boolean(runtimeReader.model)'),false);await browser.evaluate('mediaFault="missing"');await browser.click('#refresh');await browser.wait('document.querySelector("#notice").textContent.includes("素材未能取得")');assert.equal(await browser.evaluate('Boolean(runtimeReader.model)'),false);await browser.click('#refresh');report.checks.push({name:'wrong response bytes and unavailable images cannot publish a complete view; refresh can recover',ok:true});
    }
    await browser.wait('Boolean(globalThis.runtimeReader?.model)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});assert.equal(await browser.evaluate('document.querySelector("#actor-control").hidden'),true);assert.equal(await browser.evaluate('document.querySelectorAll("form[data-command]").length'),0);report.checks.push({name:name+' loads the unchanged source model, actual content and native handoffs',ok:true});
    for(const width of [390,1440,1920,2560])for(const policy of ['reading','analytical'])for(const task of knowledge.tasks){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});await browser.fill('#reader-policy',policy);
      await browser.click('[data-runtime-task="'+task.id+'"]');await browser.wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');assert.equal(await browser.evaluate('runtimeReader.verify().ok'),true);assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);assert.equal(await browser.evaluate('document.querySelectorAll("[data-asset] img").length'),await browser.evaluate('runtimeReader.plan.assets?.length??0'));report.scenarios.push({case:name,width,policy,task:task.id});
      if(policy==='reading'&&task===knowledge.tasks[0]&&[390,1440].includes(width)){await browser.evaluate('scrollTo(0,0)');const bytes=Buffer.from((await browser.send('Page.captureScreenshot',{format:'png'})).data,'base64'),file=name+'-'+width+'.png';await fs.writeFile(path.join(evidence,file),bytes);report.illustrations[file]={sha256:hash(bytes),note:ILLUSTRATION_NOTE};}
    }
    // A correct URL alone cannot excuse a missing image, wrong owner or label.
    await browser.click('[data-runtime-task="'+knowledge.tasks[0].id+'"]');await browser.wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');await browser.evaluate('document.querySelector("[data-asset] img").style.display="none"');assert.equal(await browser.evaluate('runtimeReader.verify().ok'),false);await browser.fill('#reader-policy','reading');await browser.wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');assert.equal(await browser.evaluate('runtimeReader.verify().ok'),true);await browser.evaluate('document.querySelector("[data-artifact-description]").textContent="wrong description"');assert.equal(await browser.evaluate('runtimeReader.verify().ok'),false);report.checks.push({name:name+' rejects hidden content and wrong actual image description',ok:true});
    await app.close();app=null;
  }
  assert.deepEqual(await fingerprint(),report.sources,'Source changed during actual browser verification');assert.deepEqual(await browser.evaluate('cspFailures'),[]);assert.deepEqual(browser.exceptions,[]);report.ok=true;
}catch(error){report.ok=false;report.error=error.stack;throw error;}finally{try{await browser?.close();await app?.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-runtime-media-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({ok:report.ok,scenarios:report.scenarios.length,checks:report.checks.length,baseline}));
