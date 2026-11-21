import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createApp} from './workflow/server.mjs';
import {equipmentDomain,initialState} from './workflow/domain.mjs';
import {launchBrowser} from './test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),now='2026-11-12T07:00:00Z',temp=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-identity-browser-'));
const recordId='001/A"><img src=x onerror="globalThis.pwned=true">',state=initialState(now,false);state.assets[0].id=recordId;state.assets[0].name=state.assets[1].name='同名设备';
const app=await createApp({domain:{...equipmentDomain,initialState:()=>structuredClone(state)},directory:temp,clock:()=>now,seed:false}),report={ok:false,gpu:'disabled',checks:[]};let browser;
try{
  browser=await launchBrowser();const {send,wait,click,fill,evaluate}=browser,check=name=>report.checks.push({name,ok:true});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:1100,deviceScaleFactor:1,mobile:true});await send('Page.navigate',{url:app.origin});await wait('Boolean(globalThis.workflow?.model)');await click('#commands [data-operation=request-loan]');
  const labels=await evaluate('[...document.querySelector("[name=asset]").options].map(o=>({value:o.value,text:o.textContent}))');assert.ok(labels.find(o=>o.value===recordId)?.text.includes(recordId));assert.ok(labels.find(o=>o.value==='recorder')?.text.includes('recorder'));check('duplicate business names are distinguishable by their stable identities');
  await fill('[name=asset]',recordId);await fill('[name=purpose]','带不透明身份的实际请求');await fill('[name=due]','2026-11-14');await click('#command-form button[type=submit]');await wait('!workflow.busy');assert.equal((await app.store.read()).loans[0].assetId,recordId);const id=await evaluate('workflow.receipt.record');assert.equal(await evaluate('globalThis.pwned'),undefined);check('opaque identity survives native input, JSON transport and persistence without executing markup');
  await fill('#actor','zhou');await wait('workflow.model.actor.id==="zhou"&&!workflow.busy');await click('#activity [data-operation=approve-loan]');assert.equal(await evaluate('document.querySelector("[name=loan]").value'),id);await click('#command-form button[type=submit]');await wait('!workflow.busy');await fill('#actor','lin');await wait('workflow.model.actor.id==="lin"&&!workflow.busy');
  assert.equal(await evaluate('workflow.verify().ok'),true);assert.equal(await evaluate('document.querySelector("#activity [data-fact=equipment] [data-reference-id]").textContent'),recordId);assert.equal(await evaluate('globalThis.pwned'),undefined);check('approval retains the exact referenced object and visible ownership facts');
  await click('#activity .object-details>summary');assert.ok(await evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'));assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.ok=true;console.log(JSON.stringify({ok:true,checks:report.checks.length}));
}catch(error){report.error=error.stack;throw error;}
finally{await browser?.close();await app.close();await fs.writeFile(path.join(root,'evidence/identity-browser-report.json'),JSON.stringify(report,null,2)+'\n');if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-identity-browser-'))throw Error('Unsafe cleanup');await fs.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
