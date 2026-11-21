import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {createRecordedArticleProvider} from './recorded-provider.mjs';
import {createArticleSearchDomain} from './domain.mjs';
import {createApp} from '../../workflow/server.mjs';
const now='2026-11-13T09:00:00Z',envelope=(commandId,inputs,revision)=>({commandId,inputs,expectedRevision:revision,idempotencyKey:crypto.randomUUID()});
async function usingApp(fn){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-search-http-')),provider=await createRecordedArticleProvider();let app;try{app=await createApp({directory,domain:createArticleSearchDomain({provider}),clock:()=>now});return await fn(app);}finally{await app?.close();await provider.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-search-http-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}}
async function session(origin){const response=await fetch(origin+'/api/model');return {cookie:response.headers.get('set-cookie').split(';')[0],payload:await response.json()};}
async function post(origin,current,endpoint,body){const response=await fetch(origin+endpoint,{method:'POST',headers:{Origin:origin,Cookie:current.cookie,'Content-Type':'application/json','X-CSRF-Token':current.payload.session.csrf},body:JSON.stringify(body)});return {status:response.status,payload:await response.json()};}

test('the unchanged host protocol transports typed queries, continuation, replay and reader isolation',()=>usingApp(async app=>{
  const a=await session(app.origin),b=await session(app.origin);const switched=await post(app.origin,b,'/api/demo/session',{actor:'reader-b'});b.payload=switched.payload;
  const query=envelope('search-articles',{keyword:'人工智能'},0),first=await post(app.origin,a,'/api/commands',query);assert.equal(first.status,200);assert.equal(first.payload.model.knowledge.collections[0].records.length,20);a.payload=first.payload;
  const independent=await post(app.origin,b,'/api/commands',envelope('search-articles',{keyword:'数据可视化'},0));assert.equal(independent.status,200);assert.equal(independent.payload.model.revision,1);assert.ok(independent.payload.model.knowledge.statements[0].text.includes('关键词“数据可视化”'));assert.ok(!independent.payload.model.knowledge.statements[0].text.includes('关键词“人工智能”'));
  const more=envelope('continue-results',{},1),continued=await post(app.origin,a,'/api/commands',more);assert.equal(continued.status,200);assert.equal(continued.payload.model.knowledge.collections[0].records.length,40);a.payload=continued.payload;const replay=await post(app.origin,a,'/api/commands',more);assert.equal(replay.payload.receipt.replayed,true);assert.equal(replay.payload.model.knowledge.collections[0].records.length,40);
  const unsupported=await post(app.origin,a,'/api/commands',envelope('search-articles',{keyword:'not-recorded'},2));assert.equal(unsupported.status,422);assert.equal(unsupported.payload.error.code,'REPLAY_ONLY');assert.equal(unsupported.payload.model.knowledge.collections[0].records.length,40);
}));

test('a request keeps the authority authenticated at its headers, and its response cannot grant a later actor token',{timeout:20000},()=>usingApp(async app=>{
  const original=await session(app.origin),body=JSON.stringify(envelope('search-articles',{keyword:'人工智能'},0));let ready;
  const headersAccepted=new Promise(resolve=>{ready=resolve;});let stream;
  const completed=new Promise((resolve,reject)=>{
    stream=http.request(app.origin+'/api/commands',{method:'POST',headers:{Origin:app.origin,Cookie:original.cookie,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'X-CSRF-Token':original.payload.session.csrf,Expect:'100-continue'}},res=>{let raw='';res.on('data',b=>raw+=b);res.on('end',()=>{try{resolve({status:res.statusCode,payload:JSON.parse(raw)});}catch(error){reject(error);}});});stream.once('error',reject);stream.once('continue',ready);stream.flushHeaders();
  });
  try{
    await headersAccepted;const switched=await post(app.origin,original,'/api/demo/session',{actor:'reader-b'});assert.equal(switched.status,200);stream.end(body);const response=await completed;
    assert.equal(response.status,200);assert.equal(response.payload.model.actor.id,'reader-a');assert.equal(response.payload.session.csrf,original.payload.session.csrf,'A response for A cannot hand A the current token for B');
    const state=await app.store.read();assert.ok(state.queries['reader-a']);assert.equal(state.queries['reader-b'],undefined);
    const oldView={cookie:original.cookie,payload:response.payload},wrongAuthority=await post(app.origin,oldView,'/api/commands',envelope('search-articles',{keyword:'数据可视化'},1));assert.equal(wrongAuthority.status,403);assert.equal((await app.store.read()).queries['reader-b'],undefined);
  }finally{stream?.destroy();}
}));
