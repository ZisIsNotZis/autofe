import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createApp} from '../../workflow/server.mjs';
import {launchBrowser} from '../../test-browser.mjs';
import {reservationDomain} from './domain.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),temp=await fsp.mkdtemp(path.join(os.tmpdir(),'autofe-reservation-browser-'));
const baseline=JSON.parse(fs.readFileSync(path.join(root,'evidence/engine-baseline.json'),'utf8'));
const files=['domain.mjs','POLICY.md','test.mjs','browser-check.mjs','../../workflow/server.mjs','../../workflow/store.mjs','../../workflow/protocol.mjs','../../test-browser.mjs'];
const engineFiles=Object.fromEntries(Object.keys(baseline.files).map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'../..',file))).digest('hex')]));
const engineChanged=Object.entries(baseline.files).some(([file,hash])=>engineFiles[file]!==hash);
const report={version:'0.8',ok:false,gpu:'disabled',previousEngine:baseline,engineChanged,engine:engineFiles,files:Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')])),checks:[],scenarios:[]};
const unchanged=()=>{for(const [file,hash]of Object.entries(engineFiles))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'../..',file))).digest('hex'),hash,file);};
unchanged();const app=await createApp({domain:reservationDomain,directory:path.join(temp,'data'),clock:()=> '2026-11-12T07:00:00Z'});let browser;
try{
  browser=await launchBrowser();const {send,evaluate,wait,click,fill}=browser;
  const check=name=>report.checks.push({name,ok:true});
  const actor=async id=>{await fill('#actor',id);await wait('workflow.model.actor.id==='+JSON.stringify(id)+'&&!workflow.busy');};
  const open=async()=>{await click('#commands [data-operation=reserve-space]');await wait('document.querySelector("#command-dialog").open');};
  const time=async(id,local,offset=480)=>{await fill('[data-instant="'+id+'"] [data-instant-offset]',String(offset));await fill('[data-instant="'+id+'"] [data-instant-local]',local);};
  const draft=async(title,start='2026-11-12T16:00',end='2026-11-12T17:00')=>{await fill('[name=room]','room-atlas');await fill('[name=attendees]','2');await fill('[name=needs-step-free]','false');await fill('[name=title]',title);await time('start',start);await time('end',end);};
  const submit=async()=>{await click('#command-form button[type=submit]');await wait('!workflow.busy');};
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:app.origin});await wait('Boolean(globalThis.workflow?.model)');assert.equal(await evaluate('workflow.verify().ok'),true);
  await open();await draft('类型验证');await fill('[name=needs-step-free]','');await submit();assert.equal((await app.store.read()).revision,0);assert.equal(await evaluate('document.querySelector("[name=needs-step-free]").checkValidity()'),false);check('required boolean demands an answer instead of requiring yes');
  await fill('[name=needs-step-free]','false');await fill('[name=room]','room-lumen');await fill('[name=attendees]','5');
  assert.equal(await evaluate('document.querySelector("[name=room] option[value=room-lumen]").disabled'),true);await submit();assert.equal((await app.store.read()).revision,0);assert.ok((await evaluate('document.querySelector("#error-room").textContent')).includes('容量'));assert.equal(await evaluate('document.querySelector("[name=room]").value'),'room-lumen');check('capacity filters choices while preserving an ineligible selection and explaining the failed rule');
  await fill('[name=attendees]','2');await fill('[name=needs-step-free]','true');assert.equal(await evaluate('document.querySelector("[name=room] option[value=room-lumen]").disabled'),true);await fill('[name=needs-step-free]','false');assert.equal(await evaluate('document.querySelector("[name=room] option[value=room-lumen]").disabled'),false);check('boolean no permits the smaller room; yes requires known step-free access');
  await click('#close-command');
  await open();await draft('研究讨论');await time('end','2026-11-12T15:30');await submit();assert.equal((await app.store.read()).revision,0);assert.ok((await evaluate('document.querySelector("#error-end").textContent')).includes('晚于'));check('shared predicate rejects negative time interval before HTTP commit');
  await time('end','2026-11-12T17:00');const hidden=await evaluate('document.querySelector("[name=end]").value');await fill('[data-instant=end] [data-instant-offset]','0');assert.equal(await evaluate('document.querySelector("[name=end]").value'),hidden);assert.equal(await evaluate('document.querySelector("[data-instant=end] [data-instant-local]").value'),'2026-11-12T09:00');check('native time editor changes explicit offset without moving the agreed instant');
  await submit();assert.equal((await app.store.read()).revision,1);const id=await evaluate('workflow.receipt.record');assert.equal(await evaluate('workflow.verify().ok'),true);assert.ok((await evaluate('document.querySelector("[data-due]").textContent')).includes('17:00 UTC+08:00'));assert.equal((await app.store.read()).bookings[0].attendees,2);assert.equal((await app.store.read()).bookings[0].needsStepFree,false);check('native form submits JSON number and false, persisting exact requirements and time');
  await actor('rui');await open();await draft('保密的第二场讨论');await submit();assert.equal((await app.store.read()).revision,1);assert.ok((await evaluate('document.querySelector("#dialog-notice").textContent')).includes('已有预约'));assert.equal(await evaluate('document.querySelector("[name=title]").value'),'保密的第二场讨论');check('backend interval conflict retains the draft and produces no reservation');
  await click('#close-command');assert.ok(!(await evaluate('JSON.stringify(workflow.model)')).includes('研究讨论'));await click('#reference-data>summary');await click('[data-task=inspect-occupancy]');assert.equal(await evaluate('document.querySelectorAll("#records [data-record]").length'),1);assert.ok((await evaluate('document.querySelector("#records").textContent')).includes('远山'));check('occupancy exposes the room and time without exposing another person’s purpose');
  await actor('iris');await click('#activity [data-operation=cancel-reservation]');await wait('document.querySelector("#command-dialog").open');assert.equal(await evaluate('document.querySelector("[name=booking]").value'),id);await submit();assert.equal((await app.store.read()).bookings[0].status,'cancelled');check('context-bound cancellation releases the original interval without removing history');
  await actor('rui');await open();assert.equal(await evaluate('document.querySelector("[name=title]").value'),'');await draft('保密的第二场讨论');await fill('[name=needs-step-free]','true');await submit();assert.equal((await app.store.read()).revision,3);assert.equal((await app.store.read()).bookings[1].needsStepFree,true);check('identity switch clears private drafts; the released interval accepts a typed true requirement');
  await evaluate('document.querySelector("#activity [data-fact=needs-step-free]").textContent="否"');assert.equal(await evaluate('workflow.verify().ok'),false);await evaluate('document.querySelector("#activity [data-fact=needs-step-free]").textContent="是"');assert.equal(await evaluate('workflow.verify().ok'),true);check('actual visible boolean meaning is checked rather than trusting a hidden value');
  // Corrupt actual output while keeping the fact IDs unchanged.
  const label=await evaluate('document.querySelector("#activity [data-reference-label]").textContent');await evaluate('document.querySelector("#activity [data-reference-label]").textContent="错误空间"');assert.equal(await evaluate('workflow.verify().ok'),false);await evaluate('document.querySelector("#activity [data-reference-label]").textContent='+JSON.stringify(label));assert.equal(await evaluate('workflow.verify().ok'),true);check('actual DOM observer rejects the wrong visible reference label');
  for(const width of [390,1440,1920,2560])for(const who of ['iris','rui']){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width===390});await actor(who);
    for(const mode of ['reading','analytical']){
      await click('[data-mode='+mode+']');const tasks=await evaluate('workflow.model.knowledge.tasks.map(t=>t.id)');
      for(const task of tasks){await click('[data-task='+task+']');const result=await evaluate('({verification:workflow.verify(),width:innerWidth,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth})');assert.equal(result.verification.ok,true,JSON.stringify(result));assert.equal(result.width,width);assert.ok(result.scroll<=result.client+1);report.scenarios.push({width,actor:who,mode,task});}
      await open();const geometry=await evaluate('({width:innerWidth,scroll:document.querySelector("#command-dialog").scrollWidth,client:document.querySelector("#command-dialog").clientWidth})');assert.ok(geometry.scroll<=geometry.client+1,JSON.stringify(geometry));await click('#close-command');
    }
    if(who==='rui'&&[390,1440].includes(width)){
      await click('[data-mode=reading]');await evaluate('document.querySelector("#reference-data").open=false;scrollTo(0,0)');const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/reservations-'+width+'.png'),Buffer.from(shot.data,'base64'));
      await open();const form=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'evidence/reservation-form-'+width+'.png'),Buffer.from(form.data,'base64'));await click('#close-command');
    }
  }
  unchanged();assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.ok=true;report.finalRevision=(await app.store.read()).revision;console.log(JSON.stringify({ok:true,checks:report.checks.length,scenarios:report.scenarios.length,engineChanged}));
}catch(error){report.error=error.stack;throw error;}
finally{
  await browser?.close();await app.close();fs.writeFileSync(path.join(root,'evidence/browser-report.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-reservation-browser-'))throw Error('Unsafe cleanup');await fsp.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
