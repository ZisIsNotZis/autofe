import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchBrowser} from '../../test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),file=path.join(root,'../../dist/readers/quake-snapshot-story.html');
const report={ok:false,gpu:'disabled',artifact:'dist/readers/quake-snapshot-story.html',sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),checks:[],scenarios:[]};let browser;
try{
  browser=await launchBrowser();const {send,evaluate,wait,click,fill}=browser,check=name=>report.checks.push({name,ok:true});
  await send('Page.navigate',{url:pathToFileURL(file).href});await wait('Boolean(globalThis.autoFEReader)');
  const reset=async(mode='reading')=>{await fill('#reader-policy',mode);assert.equal(await evaluate('autoFEReader.verify().ok'),true,JSON.stringify(await evaluate('autoFEReader.verify()')));};
  for(const width of [320,390,1440,1920,2560])for(const mode of ['reading','analytical']){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<=390});await reset(mode);
    if(mode==='reading'){
      assert.equal(await evaluate('document.querySelector(".story-data-details").open'),false);await click('[data-support-context] a');assert.equal(await evaluate('document.querySelector(".story-data-details").open'),true);
    }
    const result=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,records:document.querySelectorAll("[data-story-evidence] [data-record]").length,visible:document.querySelector("[data-story-evidence] [data-property]").getBoundingClientRect().height>0,verification:autoFEReader.verify()})');assert.equal(result.width,width);assert.equal(result.records,42);assert.equal(result.visible,true);assert.equal(result.verification.ok,true);assert.ok(result.scroll<=result.client+1,JSON.stringify(result));report.scenarios.push({width,mode,records:result.records});
    if([390,1440].includes(width)&&mode==='reading'){
      await evaluate('scrollTo(0,0)');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/story-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
  }
  check('support link reveals all 42 actual evidence records at every tested width and policy');
  for(const [name,mutation]of [
    ['removing the evidence while retaining all prose','document.querySelector("[data-story-evidence]").remove()'],
    ['changing the visible source coverage','document.querySelector("[data-coverage-kind]").textContent="complete"'],
    ['detaching a task-level qualifier','document.querySelector("[data-story-task] .story-qualifiers").remove()'],
    ['detaching a data qualifier from its actual collection','document.querySelector(".story-focus").append(document.querySelector("[data-qualification-context=quake-scope]"))'],
    ['retaining data but removing its visible claim attachment','document.querySelector(".story-focus .story-support").remove()'],
    ['a coherent support arrow to the wrong claim','(()=>{const a=document.querySelector("[data-story-relation=observations-support-claim] [data-end=to]");a.setAttribute("href","#story-node-snapshot-limits");a.textContent="快照结论的边界"})()'],
    ['wrong numeric fact ownership with the same value multiset','(()=>{const xs=[...document.querySelectorAll("[data-story-evidence] [data-property=magnitude]")];const b=xs.find(x=>x.textContent!==xs[0].textContent);[xs[0].textContent,b.textContent]=[b.textContent,xs[0].textContent]})()'],
  ]){await reset();await evaluate(mutation);assert.equal(await evaluate('autoFEReader.verify().ok'),false,name);check('rejects '+name);}
  await reset();await click('[data-reader-task=inspect-quakes]');assert.equal(await evaluate('autoFEReader.plan.kind'),undefined);assert.equal(await evaluate('autoFEReader.plan.records.length'),42);assert.equal(await evaluate('autoFEReader.verify().ok'),true);await click('[data-reader-task=understand-snapshot]');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('the same model switches between understanding and focused evidence inspection');
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.ok=true;console.log(JSON.stringify({ok:true,checks:report.checks.length,scenarios:report.scenarios.length}));
}catch(error){report.error=error.stack;throw error;}
finally{await browser?.close();fs.writeFileSync(path.join(root,'evidence/browser-report.json'),JSON.stringify(report,null,2)+'\n');}
