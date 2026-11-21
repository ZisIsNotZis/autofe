// Record a real pre-extension failure once. Never rewrite historical proof.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..'),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),read=async f=>JSON.parse(await fs.readFile(f,'utf8'));
try{await fs.access(path.join(root,'baseline-failures.json'));throw Error('Refusing to replace historical baseline');}catch(error){if(error.code!=='ENOENT')throw error;}
const definition=await read(path.join(root,'case.json')),capture=await read(path.join(benchmark,definition.source.capture)),oracle=await read(path.join(root,'source-oracle.json'));
const model={version:'0.5',id:'registration-guidance-baseline',label:oracle.title,description:'Understand the published registration guidance and continue to the responsible service.',sources:[{id:'official',url:oracle.url,sha256:oracle.sourceDocumentSHA256,retrievedAt:capture.at,artifact:definition.source.capture,scope:'Current official public guidance, application and help destinations.'}],concepts:[],collections:[],statements:[{id:'guidance',label:oracle.title,text:oracle.completeGuidanceText,source:'official'}],relations:[],tasks:[{id:'understand',purpose:'Understand registration and continue',verb:'understand',subject:'guidance',fields:[],context:[],requires:[]}],assets:[],actions:oracle.links.filter(a=>a.target.startsWith('https:')).map((a,i)=>({id:'continue-'+i,subject:{statement:'guidance'},purpose:a.label,target:a.target,effect:{kind:'handoff',description:'Continue at the responsible provider; no application is submitted here.'},source:'official'}))};
assert.equal(validate(model).ok,true);const mail=oracle.links.find(a=>a.target.startsWith('mailto:')),candidate=structuredClone(model);candidate.actions.push({id:'request-help-by-email',subject:{statement:'guidance'},purpose:mail.label,target:mail.target,effect:{kind:'handoff',description:'Open an email draft to the official help address; nothing is sent.'},source:'official'});const verdict=validate(candidate);assert.equal(verdict.ok,false,'This pre-extension limitation must actually reproduce');
const html=buildReaderDocument(model),report={ok:false,at:new Date().toISOString(),sourceDocumentSHA256:oracle.sourceDocumentSHA256,sourceEmail:mail,positiveHTTPDestinations:model.actions.length,mailActionValidation:verdict,websitePassed:false,artifacts:{},kernelSources:{}};
for(const f of ['core.mjs','projection.mjs','resources.mjs','build-reader.mjs','reader-app.mjs'])report.kernelSources[f]=hash(await fs.readFile(path.resolve(root,'../../../semantic',f)));
for(const [file,bytes]of Object.entries({'baseline-model.json':JSON.stringify(model,null,2)+'\n','baseline-reader.html':html})){await fs.writeFile(path.join(root,file),bytes);report.artifacts[file]=hash(bytes);}
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-guidance-baseline-'));let browser,host;
try{
  await fs.writeFile(path.join(temporary,'lab.html'),html);await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));host=await createArtifactHost({bundleRoot:temporary});browser=await launchBrowser();await browser.send('Page.navigate',{url:host.origin});await browser.wait('Boolean(globalThis.autoFEReader)');assert.equal(await browser.evaluate('autoFEReader.verify().ok'),true);assert.equal(await browser.evaluate('document.querySelectorAll(\'a[href^="mailto:"]\').length'),0);assert.equal(await browser.evaluate('document.body.innerText.includes('+JSON.stringify(mail.label)+')'),true);report.actualDOM={verificationPasses:true,emailAddressIsVisible:true,emailHandoffLinks:0};report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await browser?.close();await host?.close();assert.equal(path.dirname(temporary),path.resolve(os.tmpdir()));assert.ok(path.basename(temporary).startsWith('autofe-guidance-baseline-'));await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(root,'baseline-failures.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({reproduced:report.ok,visibleAddressWithoutAction:true,explicitMailHandoffRejected:!verdict.ok}));
