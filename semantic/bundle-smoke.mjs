// Package-level delivery check for ONE candidate release, under real HTTP and CSP.
// It never moves dist/runtime/current.json: build-release.mjs --publish does that, and only
// when this report says ok for the same release and the same round.
//
// Two failure kinds are kept apart on purpose, because they call for opposite reactions:
//   checker-unavailable — no browser binary, or it will not start. Says nothing about the
//                         package; do not publish, do not call the package broken.
//   package-failed      — the bytes are there but delivery is wrong (hash mismatch, CSP
//                         refusal, page error). This candidate must not be published.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createApp} from './workflow/server.mjs';
import {createArtifactHost} from './artifact-host.mjs';
import {launchBrowser} from './test-browser.mjs';
import {equipmentDomain} from './workflow/domain.mjs';
import {supportDomain} from './experiments/support/domain.mjs';
import {reservationDomain} from './experiments/reservations/domain.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),base=path.join(root,'dist/runtime');
const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
// The candidate is named explicitly by the caller, or taken from the prepared candidate pointer.
const flag=process.argv.indexOf('--release');
let release=flag>=0?process.argv[flag+1]:null;
if(!release){try{release=(await readJSON(path.join(base,'candidate.json'))).release;}catch(error){if(error.code!=='ENOENT')throw error;}}
if(!/^[a-f0-9]{64}$/.test(release??''))throw Error('No candidate release to check: run semantic/build-release.mjs --prepare first, or pass --release <id>');
const bundleRoot=path.join(base,release),manifest=await readJSON(path.join(bundleRoot,'manifest.json'));
const report={ok:false,release,round:process.env.AUTOFE_GATE_ROUND??null,gpu:'disabled',kind:null,checks:[]};
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-bundle-smoke-')),apps=[];let browser=null;
try{
  // Everything that can fail before a page is loaded is a checker problem, not a package problem.
  try{browser=await launchBrowser();}
  catch(error){report.kind='checker-unavailable';report.error='browser unavailable: '+error.message;throw error;}
  try{
    const {send,wait,evaluate}=browser;
    for(const domain of [equipmentDomain,supportDomain,reservationDomain]){
      const app=await createApp({domain,directory:path.join(temp,domain.id),assetsDirectory:path.join(bundleRoot,'workflow')});apps.push(app);await send('Page.navigate',{url:app.origin});await wait('Boolean(globalThis.workflow?.model)');assert.equal(await evaluate('workflow.verify().ok'),true);
      const bytes=Buffer.from(await(await fetch(app.origin+'/projection.mjs')).arrayBuffer());assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),manifest.files['projection.mjs']);report.checks.push({domain:domain.id,packagedAssets:true,verified:true});
    }
    const artifacts=await createArtifactHost({bundleRoot});apps.push(artifacts);await send('Page.navigate',{url:artifacts.origin});await wait('Boolean(globalThis.semanticLab)');assert.equal(await evaluate('semanticLab.verify().ok'),true);report.checks.push({artifact:'lab',csp:true,verified:true});
    await send('Page.navigate',{url:artifacts.origin+'/readers/reflow-story.html'});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);report.checks.push({artifact:'reader',csp:true,verified:true});
    await send('Page.navigate',{url:artifacts.origin+'/readers/quake-snapshot-story.html'});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);await browser.click('[data-support-context] a');assert.equal(await evaluate('document.querySelector(".story-data-details").open'),true);report.checks.push({artifact:'mixed evidence reader',csp:true,verified:true});
  }catch(error){report.kind='package-failed';report.error=error.stack;throw error;}
  assert.equal(browser.exceptions.length,0,JSON.stringify(browser.exceptions));
  report.ok=true;console.log(JSON.stringify({ok:true,release,checks:report.checks.length}));
}catch(error){
  // A checker that never produced a page cannot judge the package; record which kind this was.
  if(!report.kind)report.kind='checker-unavailable';
  if(!report.error)report.error=error.stack;
  throw error;
}finally{
  await browser?.close();for(const app of apps.reverse())await app.close();
  await fs.writeFile(path.join(root,'evidence/bundle-smoke.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(path.resolve(temp))!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('autofe-bundle-smoke-'))throw Error('Unsafe cleanup');
  await fs.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
