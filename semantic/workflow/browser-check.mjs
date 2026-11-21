// Real UI → HTTP → rules → disk → new model; isolated data, CPU-only browser.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {readDebugTargets,waitForDebugPort} from '../cdp-http.mjs';
import {createApp} from './server.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),temp=fs.mkdtempSync(path.join(os.tmpdir(),'autofe-workflow-browser-'));
const evidence=path.join(root,'evidence');fs.mkdirSync(evidence,{recursive:true});
const browser=process.env.AUTOFE_CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if(!fs.existsSync(browser))throw Error('Set AUTOFE_CHROME_PATH to an installed Chromium; no skipped success.');
const sourceFiles=['app.mjs','contract.mjs','activity.mjs','activity.test.mjs','command-renderer.mjs','domain.mjs','protocol.mjs','calendar.mjs','store.mjs','server.mjs','index.html','style.css','POLICY.md','test.mjs','browser-check.mjs','rules.mjs','attention.mjs','instant-input.mjs','../temporal.mjs','../cdp-http.mjs','../core.mjs','../discourse-projection.mjs','../projection.mjs','../lab/style.css'];
const report={files:Object.fromEntries(sourceFiles.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')])),gpu:'disabled',checks:[],scenarios:[],exceptions:[],ok:false};
const app=await createApp({directory:path.join(temp,'data'),clock:()=> '2026-11-12T07:00:00.000Z'});
const profile=path.join(temp,'profile');fs.mkdirSync(profile);
const active=path.join(profile,'DevToolsActivePort');
const child=spawn(browser,['--headless','--disable-gpu','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let socket,send,intercept=false,intercepted=false,interceptionError;
try{
  const port=await waitForDebugPort(active,child);
  const targets=await readDebugTargets(port);
  socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});
  let seq=0;const pending=new Map();
  send=(method,params={})=>new Promise((ok,no)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);no(Error('CDP timeout '+method));},10000);pending.set(id,{ok,no,timer});socket.send(JSON.stringify({id,method,params}));});
  socket.onmessage=event=>{
    const m=JSON.parse(event.data);
    if(m.method==='Runtime.exceptionThrown')report.exceptions.push(m.params.exceptionDetails);
    if(m.method==='Fetch.requestPaused'){
      if(intercept){intercept=false;intercepted=true;send('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'Failed'}).catch(e=>interceptionError=e);}
      else send('Fetch.continueRequest',{requestId:m.params.requestId}).catch(e=>interceptionError=e);
    }
    if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.no(Error(JSON.stringify(m.error))):p.ok(m.result);}
  };
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await sleep(50);}throw Error('UI condition timeout: '+expression);};
  const click=async selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const value=async(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const check=(name)=>report.checks.push({name,ok:true});
  const submit=async()=>{await click('#command-form button[type=submit]');await wait('!workflow.busy');};
  const actor=async id=>{await value('#actor',id);await wait('!workflow.busy&&workflow.model.actor.id==='+JSON.stringify(id));assert.equal(await evaluate('workflow.receipt'),null,'switching actors must clear previous actor receipt');};
  const operation=async(id,record)=>{
    const selector=(record?'#activity [data-subject="loans:'+record+'"]':'#commands')+' [data-operation="'+id+'"]';
    await click(selector);await wait('document.querySelector("#command-dialog").open');
    if(record){assert.equal(await evaluate('document.querySelector("[name=loan]").value'),record);assert.equal(await evaluate('document.querySelector("select[name=loan]")'),null);}
  };
  await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:app.origin});await wait('Boolean(globalThis.workflow?.model)&&!workflow.busy');assert.equal(await evaluate('workflow.verify().ok'),true);check('initial UI loads real session-filtered model');
  assert.equal(await evaluate('Boolean(document.querySelector("[data-operation=approve-loan],[data-operation=reject-loan]"))'),false);assert.equal(await evaluate('document.querySelector("#reference-data").open'),false);check('borrower sees no administrative actions and history is secondary by default');
  await operation('request-loan');
  await value('[name=asset]','camera');await value('[name=purpose]','浏览器验收：社区采访拍摄');await value('[name=due]','2026-11-19');
  await click('#close-command');await click('[data-mode=analytical]');await operation('request-loan');assert.equal(await evaluate('document.querySelector("[name=purpose]").value'),'浏览器验收：社区采访拍摄');check('closing task and changing presentation preserves in-progress business inputs');
  let shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(evidence,'desktop.png'),Buffer.from(shot.data,'base64'));
  await submit();assert.equal(await evaluate('workflow.model.revision'),1,await evaluate('document.querySelector("#notice").textContent'));const loan=await evaluate('workflow.receipt.record');assert.equal(await evaluate('workflow.receipt.commandId'),'request-loan');check('actual form submission creates pending request through server');
  await send('Page.reload');await wait('Boolean(globalThis.workflow?.model)&&!workflow.busy');assert.equal(await evaluate('workflow.model.revision'),1);assert.equal((await app.store.read()).loans.find(l=>l.id===loan).status,'pending');check('page reload restores saved state');
  await actor('zhou');await operation('approve-loan',loan);await submit();assert.equal(await evaluate('workflow.model.revision'),2);assert.equal((await app.store.read()).loans.find(l=>l.id===loan).status,'on-loan');check('reviewer approval updates stock and returns a new model');
  await actor('lin');assert.equal(await evaluate('workflow.activity.groups[0].id'),'responsibilities');await operation('return-loan',loan);await submit();assert.equal(await evaluate('workflow.model.revision'),3);assert.equal((await app.store.read()).loans.find(l=>l.id===loan).status,'returned');check('borrower return releases stock and removes current responsibility');
  await operation('request-loan');await value('[name=asset]','projector');await value('[name=purpose]','x');await value('[name=due]','2026-11-19');await submit();assert.equal(await evaluate('workflow.model.revision'),3);assert.ok((await evaluate('document.querySelector("#error-purpose").textContent')).includes('2–200'));assert.equal(await evaluate('document.querySelector("[name=purpose]").value'),'x');check('shared input validation failure preserves user input and does not commit');
  // Another independent session changes the server behind this browser's old model.
  let r=await fetch(app.origin+'/api/model'),body=await r.json();const cookie=r.headers.get('set-cookie').split(';')[0];
  r=await fetch(app.origin+'/api/demo/session',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'Content-Type':'application/json','X-CSRF-Token':body.session.csrf},body:JSON.stringify({actor:'chen'})});body=await r.json();
  r=await fetch(app.origin+'/api/commands',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'Content-Type':'application/json','X-CSRF-Token':body.session.csrf},body:JSON.stringify({commandId:'request-loan',inputs:{asset:'camera',purpose:'另一个人的拍摄申请',due:'2026-11-19'},expectedRevision:3,idempotencyKey:crypto.randomUUID()})});assert.equal(r.status,200);
  await value('[name=purpose]','业务冲突后保留的投影申请');await submit();assert.equal(await evaluate('workflow.model.revision'),4);assert.ok((await evaluate('document.querySelector("#notice").textContent')).includes('核对'));assert.equal(await evaluate('document.querySelector("[name=purpose]").value'),'业务冲突后保留的投影申请');check('stale client receives fresh model without losing its draft');
  await submit();assert.equal(await evaluate('workflow.model.revision'),5);const secondLoan=await evaluate('workflow.receipt.record');check('resubmitting reviewed draft uses the new version');
  await operation('cancel-loan',secondLoan);await submit();assert.equal((await app.store.read()).loans.find(l=>l.id===secondLoan).status,'cancelled');check('owner cancellation is executed and recorded');
  await operation('request-loan');await value('[name=asset]','projector');await value('[name=purpose]','提交成功但响应丢失的申请');await value('[name=due]','2026-11-19');
  await send('Fetch.enable',{patterns:[{urlPattern:'*/api/commands',requestStage:'Response'}]});intercept=true;
  await submit();assert.equal(intercepted,true);assert.equal(interceptionError,undefined);await send('Fetch.disable');assert.equal((await app.store.read()).revision,7);assert.equal(await evaluate('workflow.model.revision'),6);assert.equal(await evaluate('document.querySelector("#retry").hidden'),false);check('lost response after disk commit is shown as uncertain, not false success');
  assert.equal(await evaluate('document.querySelector("#command-form fieldset").disabled'),true);await click('#close-command');await operation('request-loan');assert.equal(await evaluate('document.querySelector("[name=purpose]").value'),'提交成功但响应丢失的申请');assert.equal(await evaluate('document.querySelector("#command-form fieldset").disabled'),true);check('uncertain submission cannot be silently replaced by another intent when reopening a task');
  await click('#retry');await wait('!workflow.busy');assert.equal(await evaluate('workflow.receipt.replayed'),true);assert.equal((await app.store.read()).revision,7);assert.equal((await app.store.read()).loans.filter(l=>l.purpose==='提交成功但响应丢失的申请').length,1);check('UI retry reuses key and receives original receipt without duplicate mutation');
  const heldLoan=await evaluate('workflow.receipt.record');await actor('zhou');await operation('approve-loan',heldLoan);await submit();
  await operation('reject-loan','loan-sample');await value('[name=reason]','设备需要例行检修，请改用其他设备');await submit();
  await actor('lin');await operation('request-loan');await value('[name=asset]','camera');await value('[name=purpose]','等待审核的备用拍摄申请');await value('[name=due]','2026-11-19');await submit();
  assert.deepEqual(await evaluate('workflow.activity.groups.map(g=>g.id)'),['responsibilities','declined','awaiting']);
  assert.equal(await evaluate('document.querySelector(".decision-reason").closest("details")'),null);assert.ok((await evaluate('document.querySelector(".decision-reason").textContent')).includes('例行检修'));
  assert.equal(await evaluate('Boolean(document.querySelector("[data-operation=approve-loan],[data-operation=reject-loan]"))'),false);check('holding, rejected reason and pending progress are directly visible in semantic priority order');
  await evaluate(`document.querySelector('[data-operation=return-loan]').dataset.binding=JSON.stringify({loan:'wrong-owner'})`);assert.equal(await evaluate('workflow.verify().ok'),false);await click('[data-mode=reading]');assert.equal(await evaluate('workflow.verify().ok'),true);check('negative control catches contextual action bound to wrong object');
  for(const width of [390,1440,1920,2560]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width===390});
    for(const task of ['inspect-assets','inspect-loans','inspect-history'])for(const mode of ['analytical','reading']){
      await click('[data-task='+task+']');await click('[data-mode='+mode+']');
      const result=await evaluate(`(()=>{return {width:innerWidth,clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,verification:workflow.verify(),records:document.querySelectorAll('#records [data-record]').length,clippedControls:[...document.querySelectorAll('#activity button')].filter(el=>{const card=el.closest('.activity-card').getBoundingClientRect(),r=el.getBoundingClientRect();return r.x<card.x-1||r.right>card.right+1}).map(el=>el.textContent)}})()`);
      assert.equal(result.width,width);assert.ok(result.scrollWidth<=result.clientWidth+1,JSON.stringify(result));assert.deepEqual(result.clippedControls,[],'control clipping: '+JSON.stringify(result));assert.equal(result.verification.ok,true,JSON.stringify(result));report.scenarios.push({task,mode,...result});
    }
    if(width===390||width===1440){await click('[data-mode=reading]');await evaluate('document.querySelector("#reference-data").open=false;scrollTo(0,0)');
      if(width===1440){const visibility=await evaluate(`(()=>{const held=document.querySelector('#group-responsibilities').getBoundingClientRect(),decision=document.querySelector('#group-declined').getBoundingClientRect(),reason=document.querySelector('.decision-reason').getBoundingClientRect();return {sameRow:Math.abs(held.y-decision.y)<2,holdingFirst:held.x<decision.x,reasonVisible:reason.top>=0&&reason.bottom<=innerHeight}})()`);assert.deepEqual(visibility,{sameRow:true,holdingFirst:true,reasonVisible:true});check('desktop shows held item and declined reason together before opening history');}
      shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(evidence,width===390?'mobile.png':'desktop.png'),Buffer.from(shot.data,'base64'));}
    if(width===1440){await actor('zhou');await evaluate('scrollTo(0,0)');shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(evidence,'reviewer.png'),Buffer.from(shot.data,'base64'));assert.equal(await evaluate('Boolean(document.querySelector("[data-operation=request-loan],[data-operation=return-loan]"))'),false);await actor('lin');check('reviewer lands on decision requests without borrower controls');}
  }
  // A hidden-overflow container can mask control clipping from page-level metrics.
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:1100,deviceScaleFactor:1,mobile:true});
  await operation('request-loan');
  const dialogGeometry=await evaluate(`(()=>{const panel=document.querySelector('.command-panel').getBoundingClientRect();return [...document.querySelectorAll('#command-form input:not([type=hidden]),#command-form textarea,#command-form select,#command-form button')].every(el=>{const r=el.getBoundingClientRect();return r.x>=panel.x-1&&r.right<=panel.right+1})})()`);assert.equal(dialogGeometry,true);check('mobile command dialog keeps all visible inputs and submit control within bounds');
  const clippingNegative=await evaluate(`(()=>{const form=document.querySelector('#command-form'),before=form.style.width;form.style.width='690px';const panel=document.querySelector('.command-panel').getBoundingClientRect();const clipped=[...form.querySelectorAll('input:not([type=hidden]),select,textarea,button')].some(el=>el.getBoundingClientRect().right>panel.right+1);const pageFits=document.documentElement.scrollWidth<=document.documentElement.clientWidth+1;form.style.width=before;return {clipped,pageFits};})()`);
  assert.equal(clippingNegative.clipped,true);assert.equal(clippingNegative.pageFits,true);check('negative control: hidden overflow masks clipping from page-width check, control-boundary check catches it');
  assert.equal(report.exceptions.length,0,JSON.stringify(report.exceptions));report.finalRevision=(await app.store.read()).revision;report.ok=true;
  console.log(JSON.stringify({scenarios:report.scenarios.length,checks:report.checks.length,finalRevision:report.finalRevision,exceptions:0,ok:true}));
  await send('Browser.close').catch(()=>{});
}catch(e){report.error=e.stack;throw e;}
finally{
  socket?.close();child.kill();await app.close();fs.writeFileSync(path.join(evidence,'browser-report.json'),JSON.stringify(report,null,2)+'\n');
  await sleep(150);if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-workflow-browser-'))throw Error('Unsafe cleanup target');await fsp.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
