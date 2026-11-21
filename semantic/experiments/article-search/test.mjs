import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {createRecordedArticleProvider} from './recorded-provider.mjs';
import {createArticleSearchDomain} from './domain.mjs';
import {createStore,atomicWrite} from '../../workflow/store.mjs';
import {Rejection} from '../../workflow/protocol.mjs';
import {compile,canonical} from '../../core.mjs';
import {validateModel} from '../../workflow/contract.mjs';
const now='2026-11-13T09:00:00Z',request=(commandId,inputs,expectedRevision,key=crypto.randomUUID())=>({commandId,inputs,expectedRevision,idempotencyKey:key});
async function setup(fn){const provider=await createRecordedArticleProvider(),domain=createArticleSearchDomain({provider});try{return await fn({provider,domain,state:domain.initialState(now)});}finally{await provider.close();}}

test('an information request and an explicit source-empty result remain different states',()=>setup(async({domain,state})=>{
  const initial=domain.modelFor(state,'reader-a',now);assert.equal(validateModel(initial).ok,true);assert.equal(initial.knowledge.tasks[0].verb,'understand');assert.equal(initial.commands[1].availability.allowed,false);
  const result=await domain.execute(state,'reader-a',request('search-articles',{keyword:'AutoFE-no-results-20261113-7f3b'},0),now),model=domain.modelFor(result.state,'reader-a',now);assert.equal(model.knowledge.collections[0].records.length,0);assert.equal(result.state.queries['reader-a'].reportedTotal,0);assert.ok(model.knowledge.description.includes('回放'));assert.equal(model.commands[1].availability.allowed,false);
}));

test('query results preserve source ordering, partial coverage and URLs without a second local substring search',()=>setup(async({domain,state})=>{
  const first=await domain.execute(state,'reader-a',request('search-articles',{keyword:'数据可视化'},0),now),model=domain.modelFor(first.state,'reader-a',now),plan=compile(model.knowledge,'read-results');
  assert.equal(plan.records.length,20);assert.ok(plan.records.some(r=>!r.values.title.includes('数据可视化')),'A full-text result need not repeat the query in its visible title');assert.equal(plan.collection.coverage.kind,'partial');assert.equal(first.state.queries['reader-a'].reportedTotal,null);assert.equal(model.commands[1].availability.allowed,true);assert.equal(plan.actions.length,20);
  const next=await domain.execute(first.state,'reader-a',request('continue-results',{},1),now);assert.equal(next.state.queries['reader-a'].items.length,40);assert.equal(new Set(next.state.queries['reader-a'].items.map(i=>i.id)).size,40);assert.equal(domain.modelFor(next.state,'reader-a',now).commands[1].availability.allowed,false);assert.equal(next.state.queries['reader-a'].moreOffered,true,'Recorded batches ending is not a claim that the source has no more');
}));

test('private reading revisions prevent unrelated-reader conflicts and source cursors cannot cross readers',()=>setup(async({provider,domain,state})=>{
  const a=await domain.execute(state,'reader-a',request('search-articles',{keyword:'人工智能'},0),now),cursor=a.state.queries['reader-a'].cursor;
  await assert.rejects(provider.next({cursor,owner:'reader-b'}),error=>error.code==='SOURCE_REQUERY_REQUIRED');assert.equal(provider.hasCursor(cursor,'reader-a'),true);
  const b=await domain.execute(a.state,'reader-b',request('search-articles',{keyword:'数据可视化'},0),now);assert.equal(b.state.revision,2);assert.equal(domain.modelFor(b.state,'reader-a',now).revision,1);assert.equal(domain.modelFor(b.state,'reader-b',now).revision,1);
  const publicA=canonical(domain.snapshot(b.state,'reader-a'));assert.ok(!publicA.includes('数据可视化'));assert.ok(!publicA.includes(b.state.queries['reader-b'].id));await assert.rejects(domain.execute(b.state,'reader-a',request('continue-results',{},0),now),error=>error.code==='STALE_MODEL');
}));

test('a new query replaces the previous result set instead of mixing corpora, and replay cannot overwrite it',()=>setup(async({domain,state})=>{
  const original=request('search-articles',{keyword:'人工智能'},0),a=await domain.execute(state,'reader-a',original,now),b=await domain.execute(a.state,'reader-a',request('search-articles',{keyword:'数据可视化'},1),now),replay=await domain.execute(b.state,'reader-a',original,now);
  assert.equal(replay.changed,false);assert.equal(replay.receipt.replayed,true);assert.equal(replay.state.queries['reader-a'].keyword,'数据可视化');assert.equal(replay.state.queries['reader-a'].items.length,20);assert.equal(canonical(replay.state),canonical(b.state));
}));

test('unsupported replay input and upstream failures preserve the last known data rather than becoming empty results',()=>setup(async({provider,domain,state})=>{
  const first=await domain.execute(state,'reader-a',request('search-articles',{keyword:'人工智能'},0),now),before=canonical(first.state);
  await assert.rejects(domain.execute(first.state,'reader-a',request('search-articles',{keyword:'unrecorded-word'},1),now),error=>error.code==='REPLAY_ONLY');assert.equal(canonical(first.state),before);
  const blocked={...provider,mode:'live',search:async()=>{throw new Rejection('SOURCE_NEEDS_VERIFICATION','来源要求人工验证，旧资料保留。',422);}},blockedDomain=createArticleSearchDomain({provider:blocked});await assert.rejects(blockedDomain.execute(first.state,'reader-a',request('search-articles',{keyword:'other'},1),now),error=>error.code==='SOURCE_NEEDS_VERIFICATION');assert.equal(canonical(first.state),before);assert.ok(blockedDomain.modelFor(first.state,'reader-a',now).knowledge.statements[0].text.includes('录制回放'),'Switching adapters must not relabel existing recorded data as live');
}));

test('malformed or unconfirmed empty source output is rejected before publishing state',()=>setup(async({provider,domain,state})=>{
  const genuine=await provider.search({term:'人工智能'});
  for(const mutate of [p=>{p.source.scope=42;},p=>{p.items[0].url='javascript:alert(1)';},p=>{p.items=[];p.reportedTotal=null;p.emptyMessage=null;},p=>{p.items.push(p.items[0]);}]){
    const broken=structuredClone(genuine);mutate(broken);const badDomain=createArticleSearchDomain({provider:{...provider,search:async()=>broken}});await assert.rejects(badDomain.execute(state,'reader-a',request('search-articles',{keyword:'人工智能'},0),now),error=>error.code==='INVALID_SOURCE');assert.equal(state.revision,0);assert.deepEqual(state.queries,{});
  }
}));

test('a failed save and retry of the same continuation cannot skip a batch or append it twice',()=>setup(async({provider})=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-article-search-test-'));let failNext=false,calls=0,store;const observed=[];
  const wrapped={...provider,next:async args=>{calls++;const page=await provider.next(args);observed.push(page);return page;}},domain=createArticleSearchDomain({provider:wrapped});
  try{
    store=await createStore(directory,{domain,clock:()=>now,write:async(file,value)=>{if(failNext){failNext=false;throw Error('deliberate save failure');}return atomicWrite(file,value);}});
    await store.apply('reader-a',request('search-articles',{keyword:'人工智能'},0));const before=canonical(await store.read()),continuation=request('continue-results',{},1);failNext=true;await assert.rejects(store.apply('reader-a',continuation),error=>error.code==='PERSISTENCE_FAILED');assert.equal(canonical(await store.read()),before);
    const saved=await store.apply('reader-a',continuation);assert.equal(saved.state.queries['reader-a'].items.length,40);assert.deepEqual(observed[0],observed[1]);const replay=await store.apply('reader-a',continuation);assert.equal(replay.receipt.replayed,true);assert.equal(calls,2);assert.equal(replay.state.revision,2);assert.equal(replay.state.queries['reader-a'].reportedTotal,76069);
    await store.close();store=null;const restartedProvider=await createRecordedArticleProvider(),restartedDomain=createArticleSearchDomain({provider:restartedProvider});try{store=await createStore(directory,{domain:restartedDomain,clock:()=>now});const recovered=await store.apply('reader-a',continuation);assert.equal(recovered.receipt.replayed,true);assert.equal(recovered.state.queries['reader-a'].items.length,40);assert.equal(restartedDomain.modelFor(recovered.state,'reader-a',now).commands[1].availability.allowed,false,'A lost external continuation session must require a fresh query, not fabricate a reusable cursor');}finally{await restartedProvider.close();}
  }finally{await store?.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-article-search-test-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}));

test('a failed replacement save keeps the previously committed recorded result continuable',()=>setup(async({provider})=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-article-search-test-'));let failNext=false,store;
  try{
    const domain=createArticleSearchDomain({provider});store=await createStore(directory,{domain,clock:()=>now,write:async(file,value)=>{if(failNext){failNext=false;throw Error('deliberate save failure');}return atomicWrite(file,value);}});
    await store.apply('reader-a',request('search-articles',{keyword:'人工智能'},0));const before=canonical(await store.read());failNext=true;
    await assert.rejects(store.apply('reader-a',request('search-articles',{keyword:'数据可视化'},1)),e=>e.code==='PERSISTENCE_FAILED');assert.equal(canonical(await store.read()),before);
    assert.equal(domain.modelFor(await store.read(),'reader-a',now).commands[1].availability.allowed,true);
    const continued=await store.apply('reader-a',request('continue-results',{},1));assert.equal(continued.state.queries['reader-a'].keyword,'人工智能');assert.equal(continued.state.queries['reader-a'].items.length,40);
  }finally{await store?.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-article-search-test-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}));
