import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
// A test owns one short-lived host; do not reuse pooled connections across hosts.
const request=(url,{method='GET'}={})=>new Promise((resolve,reject)=>{const req=http.request(url,{method,agent:false},res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('error',reject);res.on('end',()=>{const bytes=Buffer.concat(chunks);resolve({status:res.statusCode,headers:{get:name=>res.headers[name.toLowerCase()]??null},text:async()=>bytes.toString('utf8'),arrayBuffer:async()=>bytes});});});req.on('error',reject);req.end();});
import {createArtifactHost} from './artifact-host.mjs';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const html='<!doctype html><style>body{color:#222}</style><h1>Artifact</h1><script type="module">globalThis.artifactReady=true;</script>';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=','base64');
async function temporary(fn){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-artifact-host-'));try{return await fn(directory);}finally{if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir())||!path.basename(directory).startsWith('autofe-artifact-host-'))throw Error('Unsafe cleanup');await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100});}}
async function fixture(directory){const image='images/'+hash(png)+'.png';await fs.mkdir(path.join(directory,'images'));await fs.mkdir(path.join(directory,'readers'));for(const file of ['lab.html','readers/example.html'])await fs.writeFile(path.join(directory,file),html);await fs.writeFile(path.join(directory,image),png);const files={'lab.html':hash(html),'readers/example.html':hash(html),[image]:hash(png)};await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify({files}));return image;}
test('HTTP delivery serves only manifest artifacts and permits verified image representations under CSP',()=>temporary(async directory=>{
  const image=await fixture(directory),host=await createArtifactHost({bundleRoot:directory});
  try{
    const page=await request(host.origin+'/readers/example.html');assert.equal(page.status,200);assert.ok(page.headers.get('content-security-policy').includes("img-src 'self' data:"));assert.ok(page.headers.get('content-security-policy').includes("default-src 'none'"));assert.equal(await page.text(),html);
    const resource=await request(host.origin+'/'+image);assert.equal(resource.headers.get('content-type'),'image/png');assert.ok(resource.headers.get('cache-control').includes('immutable'));assert.equal(hash(Buffer.from(await resource.arrayBuffer())),hash(png));
    for(const attempt of [{path:'/images/..%2Freaders/example.html'},{path:'/private.json'},{path:'/',method:'POST'}])assert.equal((await request(host.origin+attempt.path,{method:attempt.method??'GET'})).status,404);
  }finally{await host.close();}
}));
test('changing source files cannot mutate a running immutable artifact host, and a later load rejects tampering',()=>temporary(async directory=>{
  await fixture(directory);const host=await createArtifactHost({bundleRoot:directory});
  try{await fs.writeFile(path.join(directory,'readers/example.html'),'different content');assert.equal(await(await request(host.origin+'/readers/example.html')).text(),html);await assert.rejects(createArtifactHost({bundleRoot:directory}),/bytes changed/);}finally{await host.close();}
}));
test('a manifest cannot turn arbitrary text into a PNG transport',()=>temporary(async directory=>{
  const image=await fixture(directory),bytes=Buffer.from('<script>unexpected()</script>');await fs.writeFile(path.join(directory,image),bytes);const manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.json'),'utf8'));manifest.files[image]=hash(bytes);await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify(manifest));await assert.rejects(createArtifactHost({bundleRoot:directory}),/Invalid PNG/);
}));
