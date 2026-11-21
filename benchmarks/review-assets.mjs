// Native-browser contact views of original bytes; no image transformation.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';
import {createArtifactHost} from '../semantic/artifact-host.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),directory=path.resolve(root,'cases',process.argv[2]??'');assert.equal(path.dirname(directory),path.join(root,'cases'));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),manifest=await fs.readFile(path.join(directory,'artifacts.json')),assets=JSON.parse(manifest),escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const figures=[];for(const asset of assets){const bytes=await fs.readFile(path.join(root,asset.artifact));assert.equal('sha256:'+hash(bytes),asset.uri);figures.push(`<figure><img src="data:${asset.mediaType};base64,${bytes.toString('base64')}" alt="${escape(asset.label)}"><figcaption>${escape(asset.label)}<br><small>${escape(asset.id)} · ${asset.uri.slice(7,19)}</small></figcaption></figure>`);}
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-assets-review-')),report={ok:false,visualInspection:'pending',assetsSHA256:hash(manifest),gpu:'disabled',pages:[]};let host,browser;
try{
  const html=`<!doctype html><meta charset="utf-8"><title>Original product asset review</title><style>body{margin:20px;font:16px system-ui}main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}figure{margin:0;padding:10px;border:1px solid #ddd;text-align:center;height:270px}img{display:block;max-width:100%;height:210px;object-fit:contain;margin:auto}small{color:#555}</style><label>Original assets <select id="page">${Array.from({length:Math.ceil(figures.length/9)},(_,i)=>`<option>${i+1}</option>`).join('')}</select></label><main></main><script type="module">const figures=${JSON.stringify(figures)};const select=document.querySelector('select');function draw(){const i=(Number(select.value)-1)*9;document.querySelector('main').innerHTML=figures.slice(i,i+9).join('')}select.onchange=draw;draw()</script>`;
  await fs.writeFile(path.join(temporary,'lab.html'),html);await fs.writeFile(path.join(temporary,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));host=await createArtifactHost({bundleRoot:temporary});browser=await launchBrowser();await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:host.origin});
  await fs.mkdir(path.join(directory,'asset-review'),{recursive:true});
  for(let page=1;page<=Math.ceil(figures.length/9);page++){await browser.wait('Boolean(document.querySelector("select"))');await browser.fill('#page',String(page));await browser.wait('document.images.length==='+Math.min(9,assets.length-(page-1)*9)+'&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});assert.equal(await browser.evaluate('document.images.length'),Math.min(9,assets.length-(page-1)*9));const shot=await browser.send('Page.captureScreenshot',{format:'png'}),bytes=Buffer.from(shot.data,'base64'),file='asset-review/page-'+page+'.png';await fs.writeFile(path.join(directory,file),bytes);report.pages.push({file,sha256:hash(bytes),assets:assets.slice((page-1)*9,page*9).map(a=>({id:a.id,uri:a.uri}))});}
  report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await browser?.close();await host?.close();assert.equal(path.dirname(temporary),path.resolve(os.tmpdir()));assert.ok(path.basename(temporary).startsWith('autofe-assets-review-'));await fs.rm(temporary,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(directory,'asset-review/report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({ok:report.ok,pages:report.pages.length,visualInspection:'pending'}));
