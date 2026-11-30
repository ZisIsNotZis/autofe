// One supported local verification entry point. No services or user data are reset.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {summarizeTap,describeTap} from './tap-summary.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),evidence=path.join(root,'evidence');await fs.mkdir(evidence,{recursive:true});
const checkOnly=process.argv.includes('--check-only');
// 12 组浏览器检查需要本机真有一个 Chromium 家族二进制（走 CDP，不用 playwright-core）。
// 缺件时是 SKIP 并点名，不是失败也不是通过 —— 静默跳过会让人分不清「没测」和「测了没过」。
const browserBinary=process.env.AUTOFE_CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const noBrowserBinary=!existsSync(browserBinary);
const skipBrowser=process.env.AUTOFE_SKIP_BROWSER==='1'||noBrowserBinary,failures=[],skipped=[];
const browserSkipReason=noBrowserBinary
  ?'SKIP: browser checks 未运行 —— 本机无浏览器二进制（AUTOFE_CHROME_PATH 未设，'+browserBinary+' 不存在）；这不是 pass'
  :'AUTOFE_SKIP_BROWSER=1: no headless browser is launched, so nothing was verified by it; this is not a pass';
// Every round gets an identity. build-release.mjs refuses a gate document from another round,
// so a pass left on disk by an earlier run can never authorize packaging this one.
const round=crypto.randomUUID();process.env.AUTOFE_GATE_ROUND=round;
const report={version:'0.9-dev',round,mode:checkOnly?'source-checks':'release',releaseEligible:!checkOnly,ok:false,at:new Date().toISOString(),node:process.version,gpu:'disabled',steps:[],sources:{}};
async function run(name,args,artifact){
  console.log('Checking '+name);const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
  const code=await new Promise((ok,no)=>{child.once('error',no);child.once('close',ok);});await fs.writeFile(path.join(evidence,artifact),stdout+stderr);
  report.steps.push({name,code,artifact:'evidence/'+artifact,sha256:crypto.createHash('sha256').update(stdout+stderr).digest('hex')});if(code!==0)failures.push(name+' (exit '+code+'; see evidence/'+artifact+')');
}
async function skip(name,reason){skipped.push({name,reason});report.steps.push({name,skipped:true,reason});}
async function fingerprint(directory){
  for(const item of await fs.readdir(path.join(root,directory),{withFileTypes:true})){
    if(['compat','dist','.data','evidence'].includes(item.name))continue;const relative=path.join(directory,item.name);
    if(item.isDirectory())await fingerprint(relative);else if(/\.(mjs|css|html|json)$/.test(item.name)||item.name==='POLICY.md')report.sources[relative.replaceAll('\\','/')]=crypto.createHash('sha256').update(await fs.readFile(path.join(root,relative))).digest('hex');
  }
}
try{
  await run('derive model artifacts from frozen sources',['build-models.mjs'],'current-models-build.log');
  await run('derive understanding model',['experiments/discourse/build-model.mjs'],'current-discourse-build.log');
  await run('derive mixed evidence model',['experiments/mixed-evidence/build-model.mjs'],'current-mixed-build.log');
  for(const id of ['sspai-com-post-102392','huawei-cn-consumer-phones'])await run('derive sourced runtime media '+id,['../benchmarks/cases/'+id+'/build-model.mjs'],'current-source-'+id+'-build.log');
  await fingerprint('');
  await run('offline artifact',['build-demo.mjs'],'current-build.log');
  await run('semantic and domain tasks',['--test','--test-reporter=tap','test.mjs','compatibility.test.mjs','identity.test.mjs','cdp-http.test.mjs','test-browser.test.mjs','reader.test.mjs','resources.test.mjs','ordering.test.mjs','numeric-query.test.mjs','query-connector.test.mjs','numeric-range.test.mjs','multi-value.test.mjs','undecided.test.mjs','composition.test.mjs','span.test.mjs','span-above.test.mjs','artifact-host.test.mjs','http-listener.test.mjs','text-projection.test.mjs','workflow/test.mjs','workflow/runtime-artifacts.test.mjs','workflow/activity.test.mjs','workflow/language.test.mjs','workflow/attention.test.mjs','workflow/instant-input.test.mjs','workflow/recovery.test.mjs','workflow/provenance.test.mjs','workflow/value-types.test.mjs','experiments/support/test.mjs','experiments/reservations/test.mjs','experiments/discourse/test.mjs','experiments/mixed-evidence/test.mjs','experiments/article-search/test.mjs','experiments/article-search/http.test.mjs','experiments/article-search/provider.test.mjs'],'current-tests.tap');
  const tapText=await fs.readFile(path.join(evidence,'current-tests.tap'),'utf8').catch(()=>null),tap=summarizeTap(tapText),tapReading=describeTap(tap);
  report.steps.push({name:'test artifact reading',artifact:'evidence/current-tests.tap',pass:tap.pass,fail:tap.fail,skipped:tap.skipped,todo:tap.todo,failing:tap.failing,reading:tapReading});
  console.log('Test artifact: '+tapReading);
  if(!tap.present||tap.pass===null||tap.fail>0)failures.push('test artifact reading: '+tapReading);
  await run('ordinary reader artifacts',['build-reader.mjs'],'current-readers-build.log');
  await run('historical gap comparison',['experiments/support/evidence.mjs'],'current-comparison.log');
// The current-state document quotes a table of delivered page identities. Those move whenever a
// shared file changes and the cases are rebuilt, and a hand-copied digest that drifts is invisible
// to every other check. This step compares the table with disk; it is here rather than in someone's
// habit so a stale row fails the run instead of waiting to be noticed.
await run('document page identities match disk',['../benchmarks/docs-match-disk.mjs'],'current-docs-match-disk.log');
// An acceptance receipt that is green about a page it does not name is the same defect as a jump
// guard that is green while the press does nothing. Browser-free and cheap, so it runs here every
// round rather than in a probe someone remembers to run.
await run('acceptance receipts name the page they judged',['../benchmarks/receipt-bindings.mjs'],'current-receipt-bindings.log');
  const BROWSER_CHECKS=[['unordered collection and field projection','ordering-browser-check.mjs'],['read projections','browser-check.mjs'],['equipment workflow','workflow/browser-check.mjs'],['support workflow','experiments/support/browser-check.mjs'],['reservation workflow','experiments/reservations/browser-check.mjs'],['discourse understanding','experiments/discourse/browser-check.mjs'],['ordinary reading experience','reader-browser-check.mjs'],['mixed evidence experience','experiments/mixed-evidence/browser-check.mjs'],['opaque business identity','identity-browser-check.mjs'],['parameterized information retrieval','experiments/article-search/browser-check.mjs'],['dynamic source-owned content','runtime-media-browser-check.mjs'],['shared local query editing','reader-query-browser-check.mjs'],['dynamic reader first screen','../benchmarks/first-screen-gate.mjs']];
  if(skipBrowser)await skip('browser checks (12 scripts)',browserSkipReason);
  else for(const [name,script]of BROWSER_CHECKS)await run(name,[script],'current-'+script.replaceAll('/','-')+'.log');
  report.browserReports={};
  if(!skipBrowser)for(const file of ['evidence/ordering-browser-report.json','evidence/browser-report.json','workflow/evidence/browser-report.json','experiments/support/evidence/browser-report.json','experiments/reservations/evidence/browser-report.json','experiments/discourse/evidence/browser-report.json','evidence/reader-browser-report.json','experiments/mixed-evidence/evidence/browser-report.json','evidence/identity-browser-report.json','experiments/article-search/evidence/browser-report.json','evidence/runtime-media/report.json','evidence/reader-query/report.json'])report.browserReports[file]=crypto.createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex');
  if(skipBrowser)report.browserReportsNote='empty on purpose: no browser check ran this round ('+(noBrowserBinary?'no browser binary: '+browserBinary+' missing':'AUTOFE_SKIP_BROWSER=1')+'); report files on disk are left over from an earlier run and are not new readings';
  const before=JSON.stringify(Object.entries(report.sources).sort());report.sources={};await fingerprint('');if(JSON.stringify(Object.entries(report.sources).sort())!==before)throw Error('Source changed during verification; refusing to package mixed evidence');
  if(!checkOnly){
    // A release certifies the browser checks. Without them there is nothing to certify, so
    // refuse before packaging rather than ship a bundle whose only support is a skipped group.
    if(skipBrowser){report.releaseEligible=false;failures.push('verified local asset bundle: no release without the browser checks it certifies ('+browserSkipReason+')');}
    else{
      // The release steps read this round's own gate document, so publish it first. Everything
      // build-release.mjs consumes is already final here: ok/releaseEligible/mode/round are set,
      // browserReports was rebuilt from fresh report files above (never inherited), and sources
      // was re-fingerprinted and compared to the pre-test snapshot on the preceding line.
      report.failures=failures;report.ok=failures.length===0;report.skipped=skipped;
      await fs.writeFile(path.join(evidence,'current.json'),JSON.stringify(report,null,2)+String.fromCharCode(10));
      // Package the candidate first and check the candidate on its own. The deployed pointer is
      // moved only by the last step, and only when that check passed for this same candidate.
      //
      // The ordering below is not cosmetic. When a round had already failed, --prepare used to be
      // called anyway; it exited 1, bundle-smoke then checked a STALE candidate.json left over from
      // an earlier run, passed on those wrong bytes, and --publish moved the served pointer inside a
      // round whose own verdict was ok:false. So: nothing is packaged after a failure, the delivery
      // check runs only when this round prepared a candidate, and publishing requires that check to
      // have run HERE. `withheldReason` is derived from what actually ran, so a round that failed
      // before packaging never claims that a delivery check failed.
      const failuresBeforeRelease=failures.length;
      let packaged=false,deliveryRan=false;
      if(!failuresBeforeRelease){
        await run('prepared local asset candidate',['build-release.mjs','--prepare'],'current-release.log');
        packaged=failures.length===failuresBeforeRelease;
      }
      if(packaged){
        await run('packaged delivery under actual HTTP and CSP',['bundle-smoke.mjs'],'current-bundle-smoke.log');
        deliveryRan=failures.length===failuresBeforeRelease;
      }
      if(deliveryRan)report.bundleSmoke=crypto.createHash('sha256').update(await fs.readFile(path.join(root,'evidence/bundle-smoke.json'))).digest('hex');
      // Only a report written by this round may describe this round's candidate. A pass or a kind
      // left over from an earlier run is not evidence about these bytes, so it is discarded here.
      try{const parsed=JSON.parse(await fs.readFile(path.join(root,'evidence/bundle-smoke.json'),'utf8'));if(parsed.round===round)report.bundleSmokeReport=parsed;}catch{}
      if(!deliveryRan){
        const withheldReason=failuresBeforeRelease?'this round failed before it prepared a candidate'
          :(packaged?'the candidate did not pass its package-level delivery check':'the candidate could not be prepared at all');
        report.publish='withheld ('+withheldReason+')';
        failures.push('publish withheld ('+withheldReason+'): the previous entry stays exactly where it was');
        console.log('Publish withheld ('+withheldReason+'): the previous entry remains the one being served.');
      }else{
        await run('published verified local assets',['build-release.mjs','--publish'],'current-publish.log');
        report.publish=failures.length===failuresBeforeRelease?'published ('+(report.bundleSmokeReport?.release??'').slice(0,8)+')':'withheld (publish failed)';
      }
    }
  }
  report.skipped=skipped;report.failures=failures;report.ok=failures.length===0;
  if(failures.length)process.exitCode=1;
  for(const s of skipped)console.log('Skipping '+s.name+' - '+s.reason);
  // 汇总单列 skipped：几条、都是谁。没有这一行，读者只能从正文里摸「这轮靠不靠得住」。
  console.log('Skipped '+skipped.length+' check group(s)'+(skipped.length?' — '+skipped.map(s=>s.name).join('; ')+' — skipped is not a pass.':''));
  console.log(failures.length?'Verification incomplete: '+failures.length+' step(s) did not pass - '+failures.join('; '):(checkOnly?'Source checks passed; the deployed bundle pointer is unchanged.':'Current bounded release checks passed. Overall project goal remains active.'));
}catch(error){report.ok=false;report.error=error.message;console.error(error.message);process.exitCode=1;}

finally{await fs.writeFile(path.join(evidence,'current.json'),JSON.stringify(report,null,2)+String.fromCharCode(10));}
