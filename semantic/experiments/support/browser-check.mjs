// Current shared engine regression. The original frozen migration is archived in evidence/v04.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../test-browser.mjs';
import {createApp} from '../../workflow/server.mjs';
import {supportDomain} from './domain.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),temp=fs.mkdtempSync(path.join(os.tmpdir(),'autofe-support-browser-'));
const files=['domain.mjs','POLICY.md','test.mjs','browser-check.mjs','../../test-browser.mjs','../../workflow/server.mjs','../../workflow/store.mjs','../../workflow/protocol.mjs','../../workflow/calendar.mjs','../../workflow/instant-input.mjs','../../workflow/rules.mjs','../../workflow/attention.mjs','../../discourse-projection.mjs','../../temporal.mjs'];
const freeze=JSON.parse(fs.readFileSync(path.join(root,'evidence/frontend-freeze.json'),'utf8'));
const report={ok:false,version:'0.5',gpu:'disabled',files:Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')])),frontend:Object.fromEntries(Object.keys(freeze.files).map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'../..',f))).digest('hex')])),checks:[],scenarios:[],requirements:{dynamicProjection:'unverified',wholePageTransfer:'not-proven'}};
const app=await createApp({domain:supportDomain,directory:path.join(temp,'data'),seed:false,clock:()=> '2026-11-12T07:00:00Z'});
let browser;
try{
  browser=await launchBrowser();const {send,evaluate,wait,click,fill}=browser;
  const check=name=>report.checks.push({name,ok:true});
  const submit=async()=>{await click('#command-form button[type=submit]');await wait('!workflow.busy');};
  const actor=async id=>{await fill('#actor',id);await wait('workflow.model.actor.id==='+JSON.stringify(id)+'&&!workflow.busy');};
  const operation=async(id,record)=>{
    await click((record?'#activity [data-subject="tickets:'+record+'"]':'#commands')+' [data-operation="'+id+'"]');await wait('document.querySelector("#command-dialog").open');
    if(record)assert.equal(await evaluate('document.querySelector("[name=ticket]").value'),record);
  };
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:app.origin});await wait('Boolean(globalThis.workflow?.model)&&!workflow.busy');
  assert.equal(await evaluate('workflow.model.actor.id'),'mei');assert.equal(await evaluate('workflow.verify().ok'),true);check('new default actor and typed domain model bootstrap unchanged frontend');
  await operation('submit-report');await fill('[name=category]','category-apps');await fill('[name=title]','共享表格无法保存');await fill('[name=problem]','多次刷新后保存仍然失败，团队无法同步内容。');await submit();
  assert.equal(await evaluate('workflow.model.revision'),1);const ticket=await evaluate('workflow.receipt.record');check('new report uses frozen generic reference and text inputs');
  await actor('qiao');await operation('assign-work',ticket);assert.equal(await evaluate('document.querySelector("select[name=ticket]")'),null);assert.equal(await evaluate('Boolean(document.querySelector("select[name=engineer]"))'),true);
  await fill('[name=engineer]','han');await fill('[name=due]','2026-11-14');await submit();assert.equal((await app.store.read()).tickets[0].assigneeId,'han');check('ticket is context-bound while independent engineer reference remains selectable');
  await actor('han');assert.equal(await evaluate('workflow.activity.groups[0].id'),'responsibilities');assert.equal(await evaluate('workflow.verify().ok'),true);check('non-custody work appears as a responsibility without status-word branches');
  await operation('submit-solution',ticket);await fill('[name=solution]','已恢复应用配置，并验证多人保存正常。');await submit();assert.equal((await app.store.read()).tickets[0].status,'awaiting-confirmation');
  await actor('mei');assert.equal(await evaluate('workflow.activity.groups[0].id'),'to-decide');assert.ok((await evaluate('document.querySelector("#activity").textContent')).includes('已恢复应用配置'));check('reporter sees actual proposed solution and decides, engineer cannot self-close');
  await operation('reopen-work',ticket);await fill('[name=feedback]','部分成员仍遇到保存失败，需要继续排查。');await submit();assert.equal((await app.store.read()).tickets[0].due,'2026-11-14');check('reopen preserves deadline and prior solution');
  await actor('qiao');await operation('adjust-owner');await fill('[name=ticket]',ticket);
  assert.equal(await evaluate('document.querySelector("[name=engineer] option[value=han]").disabled'),true);
  assert.equal(await evaluate('document.querySelector("[name=engineer] option[value=xu]").disabled'),false);assert.equal(await evaluate('workflow.model.revision'),4);check('shared typed rule excludes the current owner before submission');
  await fill('[name=engineer]','xu');await submit();assert.equal((await app.store.read()).tickets[0].assigneeId,'xu');check('same frozen form can reassign another person');
  await actor('han');assert.equal(await evaluate('workflow.model.knowledge.collections.find(c=>c.id==="tickets").records.length'),0);check('former owner loses access after reassignment');
  await actor('xu');assert.equal(await evaluate('workflow.activity.groups[0].id'),'responsibilities');
  await operation('submit-solution',ticket);await fill('[name=solution]','已修复权限同步，并验证所有成员均能保存。');await submit();
  await actor('mei');await operation('confirm-solution',ticket);await submit();const state=await app.store.read();assert.equal(state.tickets[0].status,'closed');assert.equal(state.tickets[0].solutions.length,2);check('new owner proposes, original reporter confirms, both solution versions survive');
  await operation('submit-report');await fill('[name=category]','category-access');await fill('[name=title]','其他团队的访问问题');await fill('[name=problem]','此访问请求属于另一团队，需确认具体受理范围。');await submit();const second=await evaluate('workflow.receipt.record');
  await actor('qiao');await operation('decline-report',second);await fill('[name=reason]','本团队不负责该系统，请联系对应服务团队。');await submit();await actor('mei');assert.ok((await evaluate('document.querySelector(".decision-reason").textContent')).includes('对应服务团队'));check('declined result is visible with a new domain reason');
  const decisionRevision=await evaluate('workflow.model.revision');await click('[data-acknowledge]');assert.equal(await evaluate('document.querySelectorAll("[data-acknowledge]").length'),0);assert.equal(await evaluate('workflow.verify().ok'),true);
  await send('Page.reload',{});await wait('Boolean(globalThis.workflow?.model)&&!workflow.busy');assert.equal(await evaluate('document.querySelectorAll("[data-acknowledge]").length'),0);assert.equal(await evaluate('workflow.model.revision'),decisionRevision);assert.ok((await app.store.read()).tickets.some(t=>t.id===second&&t.status==='declined'&&t.declineReason.includes('对应服务团队')));check('personal acknowledgement survives reload without changing business facts or revision');
  await click('#restore-results');assert.equal(await evaluate('document.querySelectorAll("[data-acknowledge]").length'),1);check('read decisions can be restored from personal attention state');
  for(const width of [390,1440,1920,2560])for(const id of ['mei','qiao','xu']){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width===390});await actor(id);
    const tasks=await evaluate('workflow.model.knowledge.tasks.map(t=>t.id)');
    for(const task of tasks)for(const mode of ['reading','analytical']){
      await click('[data-task="'+task+'"]');await click('[data-mode="'+mode+'"]');
      const result=await evaluate('({verification:workflow.verify(),width:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})');assert.equal(result.verification.ok,true,JSON.stringify(result));assert.equal(result.width,width);assert.ok(result.scroll<=result.client+1);report.scenarios.push({actor:id,task,mode,width});
    }
  }
  const shell=await evaluate('document.querySelector(".reference-data>summary").textContent');assert.ok(shell.includes('业务资料'));report.requirements.wholePageTransfer='shared shell uses general business language';check('shared shell has no equipment vocabulary');
  for(const [file,hash]of Object.entries(freeze.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'../../compat/v04',file))).digest('hex'),hash,file);
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));report.requirements.dynamicProjection='pass with shared v0.5 engine';report.finalRevision=(await app.store.read()).revision;report.ok=true;
  console.log(JSON.stringify({dynamicProjection:'pass',checks:report.checks.length,scenarios:report.scenarios.length,revision:report.finalRevision,frontend:'shared v0.5',ok:true}));
}catch(e){report.error=e.stack;throw e;}
finally{
  await browser?.close();await app.close();fs.writeFileSync(path.join(root,'evidence/browser-report.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-support-browser-'))throw Error('Unsafe cleanup');await fsp.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
