import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {createApp} from './server.mjs';
import {createReadOnlyDomain} from './read-only-domain.mjs';
import {artifactFile,verifyArtifact} from '../artifacts.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=','base64'),digest=crypto.createHash('sha256').update(png).digest('hex');
const knowledge=()=>({version:'0.5',id:'image-reading',label:'Read an illustration',description:'Read the source-owned illustration.',sources:[{id:'source',url:'https://example.org/',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'source.html',scope:'Illustration.'}],concepts:[],collections:[],statements:[{id:'claim',text:'The source explains this example.',source:'source'}],relations:[],tasks:[{id:'read',purpose:'Understand the example',verb:'understand',subject:'claim',fields:[],context:[],requires:[]}],assets:[{id:'illustration',subject:{statement:'claim'},label:'Example',description:'The source illustration.',mediaType:'image/png',uri:'sha256:'+digest,source:'source'}],actions:[]});
async function usingApp(fn){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-runtime-artifacts-')),contentDirectory=path.join(directory,'content'),model=knowledge(),base=createReadOnlyDomain(model);let app;
  const domain={...base,defaultActor:'a',actorRoster:()=>[{id:'a',label:'Reader A'},{id:'b',label:'Reader B'}],modelFor:(state,actor)=>{const result=base.modelFor(state,'reader');result.actor={id:actor,label:'Reader '+actor.toUpperCase()};if(actor==='b')result.knowledge.assets=[];return result;}};
  try{await fs.mkdir(contentDirectory);await fs.writeFile(path.join(contentDirectory,digest+'.png'),png);app=await createApp({directory:path.join(directory,'state'),domain,contentDirectory,presentation:'reader'});await fn({app,contentDirectory,domain});}
  finally{await app?.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-runtime-artifacts-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}
test('content identity does not grant access: current reader model authorizes actual verified bytes',()=>usingApp(async({app})=>{
  const uri=app.origin+'/artifacts/'+digest;assert.equal((await fetch(uri)).status,401);const initial=await fetch(app.origin+'/api/model'),cookie=initial.headers.get('set-cookie').split(';')[0],payload=await initial.json();
  const asset=await fetch(uri,{headers:{Cookie:cookie}});assert.equal(asset.status,200);assert.equal(asset.headers.get('content-type'),'image/png');assert.equal(asset.headers.get('cache-control'),'no-store');assert.equal(asset.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await asset.arrayBuffer()),png);
  const switched=await fetch(app.origin+'/api/demo/session',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'Content-Type':'application/json','X-CSRF-Token':payload.session.csrf},body:JSON.stringify({actor:'b'})});assert.equal(switched.status,200);assert.equal((await fetch(uri,{headers:{Cookie:cookie}})).status,404);assert.equal((await fetch(app.origin+'/artifacts/'+'0'.repeat(64),{headers:{Cookie:cookie}})).status,404);
}));
test('missing or changed content bytes are explicit failures without disclosing local paths',()=>usingApp(async({app,contentDirectory})=>{
  const initial=await fetch(app.origin+'/api/model'),cookie=initial.headers.get('set-cookie').split(';')[0],get=()=>fetch(app.origin+'/artifacts/'+digest,{headers:{Cookie:cookie}}),file=path.join(contentDirectory,digest+'.png');
  await fs.writeFile(file,'different bytes');let response=await get();assert.equal(response.status,500);assert.ok(!(await response.text()).includes(contentDirectory));await fs.unlink(file);response=await get();assert.equal(response.status,500);assert.ok(!(await response.text()).includes(contentDirectory));
}));
test('shared static/runtime artifact validation rejects invalid media declarations and signatures',()=>{
  const asset=knowledge().assets[0];assert.deepEqual(verifyArtifact(asset,png),png);assert.throws(()=>artifactFile({...asset,uri:'sha256:../outside'},'content'),/contract/);assert.throws(()=>artifactFile({...asset,mediaType:'toString'},'content'),/contract/);assert.throws(()=>verifyArtifact({...asset,mediaType:'image/webp'},png),/media type/);assert.throws(()=>artifactFile(asset),/directory/);
});
test('the public read-only adapter freezes its input and rejects state mutation and commands',async()=>{
  const input=knowledge(),domain=createReadOnlyDomain(input),state=domain.initialState();const view=domain.modelFor(state,'reader');view.actor.id='changed';domain.actorRoster()[0].id='changed';assert.equal(domain.modelFor(state,'reader').actor.id,'reader');assert.equal(domain.actorRoster()[0].id,'reader');input.statements[0].text='changed';assert.equal(domain.modelFor(state,'reader').knowledge.statements[0].text,'The source explains this example.');assert.throws(()=>domain.modelFor(state,'stranger'),/reader/);assert.throws(()=>domain.assertState({...state,revision:1}),/mutations/);await assert.rejects(domain.execute(),e=>e.code==='READ_ONLY');
});
