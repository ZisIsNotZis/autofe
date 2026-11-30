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
const startedAt=new Date().toISOString(),startedMs=Date.now();
// 这一轮的身份必须在**开始时**落盘，不能只在结束时写。
// 被 900 s 帽杀掉的那一轮没有走到 finally，盘上留着上一轮的 current.json —— 一份读起来完全正常的旧读数。
// 所以先写 status:'running' + 本轮 round id + 开始时间 + 命令行；跑完改成 'complete'（跑完≠通过，ok 另说），
// 异常改成 'aborted'。被杀掉时盘上留下的只会是「这一轮的 running」，不会被误当上一轮的结论。
const argv=[process.execPath,...process.argv.slice(1)];
const command={argv,cwd:process.cwd(),env:{AUTOFE_SKIP_BROWSER:process.env.AUTOFE_SKIP_BROWSER??null,AUTOFE_CHROME_PATH:process.env.AUTOFE_CHROME_PATH??null,node:process.version,pythonOnPath:(process.env.PATH??'').split(path.delimiter).some(dir=>existsSync(path.join(dir,'python'))||existsSync(path.join(dir,'python.exe')))}};
// 台账要说出「是哪一版 verify.mjs 写的」。没有这一行，改过脚本之后跑的轮次和改之前跑的轮次
// 在盘上看起来一样 —— 而这正是 #4493 修的同一类问题（绿了但没说它量的是哪一份）。
// 路径写成**相对仓库根**（semantic/verify.mjs），不是相对 semantic/ —— 后者会让读者在根目录读不到。
const scriptPath=fileURLToPath(import.meta.url),repoRoot=path.dirname(root);
const scriptDigest=crypto.createHash('sha256').update(await fs.readFile(scriptPath)).digest('hex');
const report={version:'0.9-dev',round,status:'running',startedAt,finishedAt:null,ms:null,script:{path:path.relative(repoRoot,scriptPath).replaceAll('\\','/'),sha256:scriptDigest},command,mode:checkOnly?'source-checks':'release',releaseEligible:!checkOnly,ok:false,at:startedAt,node:process.version,gpu:'disabled',steps:[],sources:{}};
// finishedAt 只在 status != 'running' 时才有值。给 running 写一个 finishedAt 会让一份被 SIGKILL 的台账
// 看起来像跑完了 —— 这个缺陷是我自己的负控（kill -9）抓出来的，不是推理出来的。
// 原子写：先写临时文件再 rename。被 SIGKILL 时盘上要么是上一份完整台账，要么是本轮的完整台账，
// 不会是「写了一半、JSON 解析不了」的文件 —— 一个解析不了的台账和一份旧台账一样会让人读错。
const ledgerPath=path.join(evidence,'current.json');
const writeLedger=async()=>{if(report.status!=='running'){report.finishedAt=new Date().toISOString();report.ms=Date.now()-startedMs;}const temporary=ledgerPath+'.'+round+'.tmp';await fs.writeFile(temporary,JSON.stringify(report,null,2)+String.fromCharCode(10));await fs.rename(temporary,ledgerPath);};
await writeLedger();
// 每一步都有自己的墙钟上限。上一轮的教训：整个进程只在外面套了一个 900 s 帽，于是一个卡住的子进程会
// 把整轮杀掉，连最后那步「到底卡在哪」都写不下来。现在是卡住的那一步变成具名红（exit 124 + 它的最后
// 一段输出 + 超时秒数），其余步骤照常跑完，台账照样写完。默认 600 s 是实测最慢一步（2.2 s）的 270 倍。
const stepTimeoutMs=Number(process.env.AUTOFE_STEP_TIMEOUT_MS??600000);
async function run(name,args,artifact){
  console.log('Checking '+name);const stepStartedAt=new Date().toISOString(),stepStartedMs=Date.now();
  const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
  let timer,timeout=false;
  const capped=new Promise(ok=>{timer=setTimeout(()=>{timeout=true;child.kill('SIGKILL');ok(124);},stepTimeoutMs);});
  const code=await Promise.race([new Promise((ok,no)=>{child.once('error',no);child.once('close',ok);}),capped]);clearTimeout(timer);
  const tail=[];const all=(stdout+stderr).trimEnd().split(/\r?\n/);tail.push(...all.slice(-5));
  if(timeout)stdout+=String.fromCharCode(10)+'[verify] step killed after '+stepTimeoutMs+' ms; last output is quoted in the ledger';await fs.writeFile(path.join(evidence,artifact),stdout+stderr);
  const ms=Date.now()-stepStartedMs;
  report.steps.push({name,code,artifact:'evidence/'+artifact,sha256:crypto.createHash('sha256').update(stdout+stderr).digest('hex'),startedAt:stepStartedAt,ms,timeout,lastOutput:tail});
  console.log('  -> exit '+code+' in '+(ms/1000).toFixed(1)+' s ('+name+')'+(timeout?' TIMEOUT: killed after '+stepTimeoutMs+' ms; last output: '+tail.join(' | '):''));
  if(code!==0)failures.push(name+' (exit '+code+(timeout?', step killed after '+stepTimeoutMs+' ms; last output: '+tail.join(' | '):'')+'; see evidence/'+artifact+')');
}
async function skip(name,reason){const at=new Date().toISOString();skipped.push({name,reason});report.steps.push({name,skipped:true,reason,startedAt:at,ms:0});}
// 已知的既有红，逐条按「步骤名 + 测试名」精确点名。它们**仍然是红**：本轮照旧退出 1。
// 这里只给台账加一个分类，让读者不必手里 diff 两轮才知道本轮坏了什么。
// 新增一条的前提是：能指出它在本轮之前就存在（日期 + 记录位置），否则不许写进来。
const KNOWN_PREEXISTING=[
  {step:'semantic and domain tasks',test:'NI exact labels and every cell agree with separately authored legacy model',reason:'sparse-checkout 环境缺口：m1/curated/ 537 个文件带 skip-worktree 且不在盘上，测试读不到 fixture；不是产品缺陷（#3253 记录）'},
];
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
  // 把本轮的红分成两类，写进台账：本轮新红 / 已登记的既有红。分类不改变退出码 —— 既有红也照样让本轮 exit 1，
  // 否则「登记」就成了让门变绿的手段。分类只回答读者最想问的一句：这一轮比上一轮坏了没有。
  const failingTests=tap.failing??[];
  const known=failingTests.filter(test=>KNOWN_PREEXISTING.some(entry=>entry.step==='semantic and domain tasks'&&entry.test===test));
  const fresh=failingTests.filter(test=>!known.includes(test));
  const untrackedPreExisting=KNOWN_PREEXISTING.filter(entry=>entry.step==='semantic and domain tasks'&&!failingTests.includes(entry.test)).map(entry=>entry.test);
  report.steps.push({name:'test artifact reading',artifact:'evidence/current-tests.tap',pass:tap.pass,fail:tap.fail,skipped:tap.skipped,todo:tap.todo,failing:tap.failing,reading:tapReading,
    failuresNewThisRound:fresh, failuresKnownPreexisting:known.map(test=>({test,reason:KNOWN_PREEXISTING.find(entry=>entry.test===test).reason})),
    knownEntriesThatDidNotReproduce:untrackedPreExisting});
  console.log('Test artifact: '+tapReading);
  if(fresh.length)console.log('  本轮新红 ('+fresh.length+'): '+fresh.join('; '));
  if(known.length)console.log('  已登记既有红 ('+known.length+'，仍然是红，本轮照旧退出 1): '+known.join('; '));
  if(untrackedPreExisting.length)console.log('  登记过但本轮没复现 ('+untrackedPreExisting.length+'): '+untrackedPreExisting.join('; '));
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
// Above the receipts sits the delivery's own digests, and above that sits this file's digest. A
// signed digest whose bytes nobody archived is a claim, not evidence: `#4508` signed
// 81f9d54346fa92ad... and that byte version no longer exists anywhere. So every round asks whether
// the registry and the disk still agree — an edit to a registered file without a register row is a
// named red here, not something a reader has to diff by hand.
await run('signed bytes are archived and match the registry',['../records/signed-bytes.mjs'],'current-signed-bytes.log');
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
      await writeLedger();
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
  // status 说的是「这一轮跑完了没有」，不是「通过了没有」。被帽杀掉/抛异常跑的是 'aborted'，
  // 这样盘上一份没有 finishedAt 的 running（进程被杀，finally 也没执行到）和一份 aborted 都不会被当成结论。
  report.status='complete';
  if(failures.length)process.exitCode=1;
  for(const s of skipped)console.log('Skipping '+s.name+' - '+s.reason);
  // 汇总单列 skipped：几条、都是谁。没有这一行，读者只能从正文里摸「这轮靠不靠得住」。
  console.log('Skipped '+skipped.length+' check group(s)'+(skipped.length?' — '+skipped.map(s=>s.name).join('; ')+' — skipped is not a pass.':''));
  console.log(failures.length?'Verification incomplete: '+failures.length+' step(s) did not pass - '+failures.join('; '):(checkOnly?'Source checks passed; the deployed bundle pointer is unchanged.':'Current bounded release checks passed. Overall project goal remains active.'));
}catch(error){report.ok=false;report.status='aborted';report.error=error.message;console.error(error.message);process.exitCode=1;}
finally{report.aborted=report.status!=='complete';await writeLedger();}
