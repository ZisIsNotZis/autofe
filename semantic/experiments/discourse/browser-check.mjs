import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchBrowser} from '../../test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),artifact=path.join(root,'../../dist/index.html');
const report={version:'0.6',ok:false,gpu:'disabled',artifact:'dist/index.html',sha256:crypto.createHash('sha256').update(fs.readFileSync(artifact)).digest('hex'),checks:[],scenarios:[]};
let browser;
try{
  browser=await launchBrowser();const {send,evaluate,wait,click}=browser,check=name=>report.checks.push({name,ok:true});
  await send('Page.navigate',{url:pathToFileURL(artifact).href});await wait('Boolean(globalThis.semanticLab)');await click('[data-case="3"]');
  for(const width of [320,390,1440,1920,2560])for(const mode of ['reading','analytical']){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<=390});await click('[data-mode='+mode+']');
    const result=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,verification:semanticLab.verify(),nodes:document.querySelectorAll("#output [data-story-statement]").length,relations:document.querySelectorAll("#output [data-story-relation]").length,queryHidden:document.querySelector(".query").hidden})');assert.equal(result.width,width);assert.ok(result.scroll<=result.client+1,JSON.stringify(result));assert.equal(result.verification.ok,true,JSON.stringify(result));assert.equal(result.nodes,6);assert.equal(result.relations,5);assert.equal(result.queryHidden,true);report.scenarios.push({width,mode,...result});
    if([390,1440].includes(width)&&mode==='reading'){await evaluate('document.querySelector(".canvas").scrollIntoView()');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/story-'+width+'.png'),Buffer.from(shot.data,'base64'));}
  }
  check('direct understanding renders six statements and five real relationships without a record query');
  const reset=async()=>{await click('[data-mode=reading]');assert.equal(await evaluate('semanticLab.verify().ok'),true);};
  await reset();await evaluate('document.querySelector("[data-story-statement=two-dimensional-exception]").closest("article").remove()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('removing an exception while retaining the main requirement is rejected');
  await reset();await evaluate('document.querySelector(".story-focus .story-qualifiers").remove()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('retaining every paragraph while detaching its visible qualification context is rejected');
  await reset();await evaluate('(()=>{const a=document.querySelector("[data-story-statement=reflow-rule]"),b=document.querySelector("[data-story-statement=two-dimensional-exception]");[a.textContent,b.textContent]=[b.textContent,a.textContent]})()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('same page word bag with swapped claim ownership is rejected');
  await reset();await evaluate('(()=>{const a=document.querySelector("[data-story-relation=table-limits-exception] [data-end=to]");a.href="#story-node-reflow-rule";a.textContent="重排要求"})()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('a coherent-looking visible link to the wrong qualification target is rejected');
  await reset();await evaluate('(()=>{const r=document.querySelector("[data-story-relation=exception-limits-rule]");r.dataset.relationType="supports";r.querySelector("[data-relation-label]").textContent="支持"})()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('turning a qualifier into visible support is rejected even when label and metadata agree');
  await reset();await evaluate('(()=>{const s=document.querySelector("[data-story-statement=reflow-rule]");s.dataset.source="wcag-explanation";document.querySelector("[data-statement-source=reflow-rule]").href=document.querySelector("[data-story-source=wcag-explanation] a").href})()');assert.equal(await evaluate('semanticLab.verify().ok'),false);check('substituting an informative source for the normative statement is rejected');
  await reset();await evaluate('(()=>{const p=document.querySelector(".story-statements");p.append(p.firstElementChild)})()');assert.equal(await evaluate('semanticLab.verify().ok'),true);check('changing presentation order alone preserves business meaning');
  await reset();for(const kind of ['condition','relation','layout']){await click('[data-probe='+kind+']');assert.ok((await evaluate('document.querySelector("#probe-result").textContent')).includes('反例已被拒绝'));}check('interactive falsification controls work for statement tasks');
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.ok=true;console.log(JSON.stringify({ok:true,checks:report.checks.length,scenarios:report.scenarios.length}));
}catch(error){report.error=error.stack;throw error;}
finally{await browser?.close();fs.writeFileSync(path.join(root,'evidence/browser-report.json'),JSON.stringify(report,null,2)+'\n');}
