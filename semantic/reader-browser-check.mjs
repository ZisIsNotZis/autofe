import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchBrowser} from './test-browser.mjs';
import {buildReaderDocument} from './build-reader.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),models=['ni-rates','bank-holidays','earthquake-events','reflow-story','quake-snapshot-story'].map(name=>JSON.parse(fs.readFileSync(path.join(root,'models',name+'.json'),'utf8')));
const report={version:'0.7',ok:false,gpu:'disabled',artifacts:{},checks:[],scenarios:[]},temp=fs.mkdtempSync(path.join(os.tmpdir(),'autofe-reader-browser-'));let browser;
try{
  browser=await launchBrowser();const {send,evaluate,wait,fill}=browser,check=name=>report.checks.push({name,ok:true});
  for(const m of models){
    const artifact='dist/readers/'+m.id+'.html',file=path.join(root,artifact);report.artifacts[artifact]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    for(const width of [320,390,1440,1920,2560]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<=390});await send('Page.navigate',{url:pathToFileURL(file).href});await wait('Boolean(globalThis.autoFEReader)');
      for(const task of m.tasks)for(const mode of ['reading','analytical']){
        if(m.tasks.length>1)await browser.click('[data-reader-task='+task.id+']');await fill('#reader-policy',mode);
        const result=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,verification:autoFEReader.verify()})');assert.equal(result.width,width);assert.ok(result.scroll<=result.client+1,JSON.stringify({model:m.id,...result}));assert.equal(result.verification.ok,true,JSON.stringify(result));report.scenarios.push({model:m.id,width,task:task.id,mode});
      }
      if(m.id==='reflow-story'&&[390,1440].includes(width)){
        await fill('#reader-policy','reading');await evaluate('scrollTo(0,0)');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'experiments/discourse/evidence/reader-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
    }
  }
  check('four source-backed models work as ordinary reading pages with task and policy changes');
  const story=pathToFileURL(path.join(root,'dist/readers/reflow-story.html')).href;
  await send('Emulation.setScriptExecutionDisabled',{value:true});await send('Page.navigate',{url:story});await wait('document.querySelectorAll("[data-story-statement]").length===6');assert.ok((await evaluate('document.querySelector("#reader-output").innerText')).includes('二维布局'));check('initial static output remains readable when script execution is disabled');await send('Emulation.setScriptExecutionDisabled',{value:false});
  const m=structuredClone(models[3]),payload='</script><script>globalThis.pwned=true</script><img src=x onerror="globalThis.pwned=true">';m.statements[0].text=payload;
  const file=path.join(temp,'author-text.html');fs.writeFileSync(file,buildReaderDocument(m));await send('Page.navigate',{url:pathToFileURL(file).href});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('globalThis.pwned'),undefined);assert.equal(await evaluate('document.querySelector("[data-story-statement=reflow-rule]").textContent'),payload);assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('author text retains its exact meaning without executing markup or script');
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.ok=true;console.log(JSON.stringify({ok:true,scenarios:report.scenarios.length,checks:report.checks.length}));
}catch(error){report.error=error.stack;throw error;}
finally{await browser?.close();fs.writeFileSync(path.join(root,'evidence/reader-browser-report.json'),JSON.stringify(report,null,2)+'\n');if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-reader-browser-'))throw Error('Unsafe cleanup');await fsp.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
