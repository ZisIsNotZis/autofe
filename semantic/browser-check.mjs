// Integration evidence from actual DOM, CPU-only Edge, no npm dependencies.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchBrowser} from './test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const report={artifact:'dist/index.html',sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'dist/index.html'))).digest('hex'),gpu:'disabled',scenarios:[],checks:[],exceptions:[]};
fs.mkdirSync(path.join(root,'evidence'),{recursive:true});
let browser;
try{
  browser=await launchBrowser();report.exceptions=browser.exceptions;
  const {send,evaluate,wait}=browser;
  for(const width of [390,1440,1920,2560]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width===390});
    await send('Page.navigate',{url:pathToFileURL(path.join(root,'dist/index.html')).href});
    await wait('Boolean(globalThis.semanticLab)',{timeout:30000});
    for(let example=0;example<3;example++)for(const mode of ['analytical','reading']){
      await evaluate(`document.querySelector('[data-case="${example}"]').click();document.querySelector('[data-mode="${mode}"]').click();`);
      const result=await evaluate(`(()=>{const p=semanticLab.plan;return {width:innerWidth,model:p.model,mode:semanticLab.mode,records:p.records.length,facts:document.querySelectorAll('#output [data-property]').length,verification:semanticLab.verify(),pageWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,rows:document.querySelectorAll('#output [data-record]').length};})()`);
      assert.equal(result.width,width);assert.equal(result.verification.ok,true,JSON.stringify(result));assert.equal(result.rows,result.records);assert.equal(result.facts,result.records*4);assert.ok(result.pageWidth<=result.clientWidth+1,'page must not overflow: '+JSON.stringify(result));report.scenarios.push(result);
      if(width===1440&&example===0&&mode==='analytical'){
        await evaluate('scrollTo(0,0)');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/desktop.png'),Buffer.from(shot.data,'base64'));
      }
      if(width===1440&&example===1&&mode==='reading'){
        await evaluate('document.querySelector(".canvas").scrollIntoView()');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/reading.png'),Buffer.from(shot.data,'base64'));
      }
      if(width===390&&example===0&&mode==='analytical'){
        await evaluate('document.querySelector(".canvas").scrollIntoView()');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/mobile.png'),Buffer.from(shot.data,'base64'));
      }
    }
  }
  await evaluate('document.querySelector("[data-case=\\"0\\"]").click()');
  for(const probe of ['swap','condition','order','layout']){
    await evaluate(`document.querySelector('[data-probe="${probe}"]').click()`);
    const result=await evaluate('document.querySelector("#probe-result").textContent');assert.ok(result.includes('反例已被拒绝'),result);report.checks.push({name:'UI negative control: '+probe,ok:true});
  }
  await evaluate('document.querySelector("#query-value").value="A";document.querySelector("#query-value").dispatchEvent(new Event("input"))');
  assert.equal(await evaluate('semanticLab.plan.records.length'),1);assert.equal(await evaluate('semanticLab.verify().ok'),true);report.checks.push({name:'actual search updates query and output',ok:true});
  await evaluate('document.querySelector("#query-value").value="absent";document.querySelector("#query-value").dispatchEvent(new Event("input"))');
  assert.equal(await evaluate('semanticLab.plan.records.length'),0);assert.ok(await evaluate('Boolean(document.querySelector(".empty"))'));assert.equal(await evaluate('semanticLab.verify().ok'),true);report.checks.push({name:'empty result preserves coverage context',ok:true});
  await evaluate('document.querySelector("#clear-query").click();document.querySelector("#task-select").value="compare-employer";document.querySelector("#task-select").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('semanticLab.plan.collection.id'),'employer-rates');assert.equal(await evaluate('semanticLab.verify().ok'),true);report.checks.push({name:'task switching changes subject without special renderer',ok:true});
  for(const [name,expression]of [
    ['wrong field label','document.querySelector("#output [data-label]").textContent="Wrong owner"'],
    ['wrong column position','(()=>{const h=document.querySelectorAll("#output th");h[0].before(h[1]);})()'],
    ['wrong visible source target','document.querySelector("#output [data-source-evidence] a").setAttribute("href","https://example.invalid")'],
    ['wrong actual cell value','document.querySelector("#output [data-property]").textContent="BAD"'],
  ]){
    await evaluate('document.querySelector("[data-mode=\\"analytical\\"]").click();'+expression);assert.equal(await evaluate('semanticLab.verify().ok'),false);report.checks.push({name,ok:true});
  }
  await evaluate('document.querySelector("[data-mode=\\"reading\\"]").click();const bad=JSON.parse(document.querySelector("#model-editor").value);bad.layout="banner";document.querySelector("#model-editor").value=JSON.stringify(bad);document.querySelector("#apply-model").click()');
  assert.ok((await evaluate('document.querySelector("#model-errors").textContent')).includes('layout'));assert.equal(await evaluate('semanticLab.verify().ok'),true);report.checks.push({name:'invalid editor model refused while valid output remains usable',ok:true});
  assert.equal(report.exceptions.length,0,JSON.stringify(report.exceptions));
  report.ok=true;
  console.log(JSON.stringify({scenarios:report.scenarios.length,interactionAndNegativeChecks:report.checks.length,exceptions:report.exceptions.length,ok:true}));

}catch(e){report.ok=false;report.error=e.stack;throw e;}
finally{
  await browser?.close();
  fs.writeFileSync(path.join(root,'evidence/browser-report.json'),JSON.stringify(report,null,2)+'\n');
}
