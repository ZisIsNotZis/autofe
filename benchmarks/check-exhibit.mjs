import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';
import {createArtifactHost} from '../semantic/artifact-host.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),pointer=JSON.parse(await fs.readFile(path.resolve(root,'../.cache/benchmark-exhibits/current.json'),'utf8')),report={ok:false,websitePassed:false,gpu:'disabled',checks:[]};let host,browser;
try{
  const expected=path.resolve(root,'../.cache/benchmark-exhibits',pointer.identity);assert.match(pointer.identity,/^[a-f0-9]{64}$/);assert.equal(path.resolve(pointer.directory),expected);report.exhibit=pointer.identity;
  host=await createArtifactHost({bundleRoot:expected});browser=await launchBrowser();const {send,evaluate,wait,fill}=browser;
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.cspFailures=[];document.addEventListener("securitypolicyviolation",e=>cspFailures.push(e.violatedDirective));'});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:host.origin});await wait('document.images.length===2&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
  const caseIDs=await evaluate('[...document.querySelector("#case").options].map(o=>o.value)');
  for(const id of caseIDs){
    await fill('#case',id);
    const sceneIDs=await evaluate('[...document.querySelector("#scene").options].map(o=>o.value)');
    for(const scene of sceneIDs)for(const width of ['1440','390']){
      await fill('#scene',scene);await fill('#width',width);await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
      assert.equal(await evaluate('[...document.images].every(i=>i.getBoundingClientRect().width<=i.naturalWidth+1)'),true);
      assert.equal(await evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);
      const tops=await evaluate('[...document.querySelectorAll(".pane")].map(p=>p.getBoundingClientRect().top)');assert.ok(Math.abs(tops[0]-tops[1])<1,'Desktop comparison must actually be side by side');
      const expected=JSON.parse(await fs.readFile(path.join(pointer.directory,'manifest.json'),'utf8')).cases.find(c=>c.slug===id).snapshots.find(v=>v.scene===scene&&v.width===Number(width));assert.ok(expected);
      assert.equal(await evaluate('document.querySelector("#query").textContent'),Object.keys(expected.query).length?'Query: '+JSON.stringify(expected.query):'Whole task, no filter');
      assert.equal(await evaluate('document.querySelector("#reader").getAttribute("href")'),'readers/'+id+'.html');
      report.checks.push({case:id,scene,width,sourceAndOutputLoaded:true,noUpscaling:true,noPageOverflow:true,sideBySide:true});
    }
  }
  assert.equal(await evaluate('(()=>{const panes=document.querySelectorAll(".pane");panes[0].scrollTop=400;return panes[0].scrollTop===400&&panes[1].scrollTop===0})()'),true);await evaluate('document.querySelector(".pane").scrollTop=0');
  await fill('#width','1440');await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
  const shot=await send('Page.captureScreenshot',{format:'png'}),bytes=Buffer.from(shot.data,'base64');await fs.mkdir(path.join(root,'evidence'),{recursive:true});await fs.writeFile(path.join(root,'evidence/comparison-desktop.png'),bytes);report.screenshotSHA256=crypto.createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(await evaluate('cspFailures'),[]);assert.equal(await evaluate('document.querySelectorAll("tbody tr").length'),40);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:true});
  for (const id of caseIDs) {
    await fill('#case',id);
    await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
    const dimensions=await evaluate('({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,panes:[...document.querySelectorAll(".pane")].map(p=>p.getBoundingClientRect().top)})');
    assert.ok(dimensions.scroll<=dimensions.viewport+1,id+' mobile overflow: '+dimensions.scroll+' / '+dimensions.viewport);
    assert.ok(dimensions.panes[1]>dimensions.panes[0],id+' comparison should stack on mobile');
    report.checks.push({case:id,viewport:390,noPageOverflow:true,comparisonStacked:true});
  }
  await browser.click('#reader');await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});const readerVerification=await evaluate('autoFEReader.verify()');assert.equal(readerVerification.ok,true,JSON.stringify(readerVerification.errors));assert.deepEqual(await evaluate('cspFailures'),[]);
  assert.equal(browser.exceptions.length,0);report.ok=true;console.log(JSON.stringify({ok:true,checks:report.checks.length,websitePassed:false}));
}catch(error){report.error=error.stack;throw error;}finally{try{await browser?.close();await host?.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.mkdir(path.join(root,'evidence'),{recursive:true});await fs.writeFile(path.join(root,'evidence/exhibit-checks.json'),JSON.stringify(report,null,2)+'\n');}
