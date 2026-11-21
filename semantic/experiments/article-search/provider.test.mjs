// Controlled native-source fixture, not acceptance of the public 36kr service.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {listenBrowserHTTP} from '../../http-listener.mjs';
import {createPublicArticleProvider} from './provider.mjs';

// 同上：缺二进制也是「没测」，带原因进 TAP；不要让一个环境事实伪装成断言失败。
const browserBinary=process.env.AUTOFE_CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browserSkip=process.env.AUTOFE_SKIP_BROWSER==='1'
  ?'AUTOFE_SKIP_BROWSER=1: no headless browser was launched, so this source-adapter check did not run; this is not a pass'
  :(!existsSync(browserBinary)
    ?`SKIP: no browser binary at ${browserBinary} and AUTOFE_CHROME_PATH is unset, so this source-adapter check did not run; this is not a pass`
    :false);

test('native source adapter observes requests passively, preserves evidence and never turns verification into empty results',{skip:browserSkip},async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-source-adapter-'));let nextCalls=0;
  const article=id=>`<article class="kr-flow-article-item"><a class="article-item-title" href="https://36kr.com/p/${id}">Title ${id}</a><p class="article-item-description">Full text match</p><time class="kr-flow-bar-time">2026-11-13</time></article>`;
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://fixture'),term=decodeURIComponent(url.pathname.split('/').at(-1));
    res.setHeader('Content-Type',url.pathname==='/search/next'?'application/json':'text/html; charset=utf-8');
    if(url.pathname==='/search/next'){
      let raw='';for await(const chunk of req)raw+=chunk;assert.equal(JSON.parse(raw).param.searchWord,'query');nextCalls++;res.end(JSON.stringify({code:0,data:{itemList:[{itemId:2}],hasNextPage:1,totalNum:99}}));return;
    }
    if(term==='blocked'){res.end('<p>请完成下列验证</p>');return;}
    if(term==='empty'){res.end('<div class="kr-search-nodata">没有找到 empty 相关结果</div>');return;}
    if(!url.pathname.startsWith('/search/articles/')){res.statusCode=404;res.end();return;}
    const order=url.searchParams.get('sort')==='date'?'发布时间':'相关性';
    // An ordinary native page performs its own fetch and updates its own DOM.
    res.end(`<div class="filter-tab"><b class="active">${order}</b></div><main>${article(1)}</main><button class="kr-loading-more-button show">More</button><script>document.querySelector('button').onclick=async()=>{if(!fetch.toString().includes('[native code]'))throw Error('fetch replaced');await fetch('/search/next',{method:'POST',body:JSON.stringify({param:{searchWord:'query'}})}).then(r=>r.json());document.querySelector('main').insertAdjacentHTML('beforeend',${JSON.stringify(article(2))});};</script>`);
  });
  await listenBrowserHTTP(server,{port:0});const provider=createPublicArticleProvider({directory,origin:'http://127.0.0.1:'+server.address().port,proxy:null});
  try{
    const first=await provider.search({term:'query',owner:'a',requestId:'first'});assert.deepEqual(first.items.map(i=>i.id),['1']);assert.equal(first.reportedTotal,null);assert.ok(first.cursor);
    await assert.rejects(provider.next({cursor:first.cursor,owner:'b'}),e=>e.code==='SOURCE_REQUERY_REQUIRED');
    const next=await provider.next({cursor:first.cursor,owner:'a'});assert.deepEqual(next.items.map(i=>i.id),['2']);assert.equal(next.reportedTotal,99);assert.ok(next.responseEvidence);
    for(const evidence of [next.source,{artifact:path.join(directory,next.document.artifact),sha256:next.document.sha256},{artifact:path.join(directory,next.responseEvidence.artifact),sha256:next.responseEvidence.sha256}])assert.equal(crypto.createHash('sha256').update(await fs.readFile(evidence.artifact)).digest('hex'),evidence.sha256);
    const sorted=await provider.search({term:'query',ordering:'published',owner:'a',requestId:'sorted'});assert.equal(sorted.observedOrdering,'发布时间');assert.equal(new URL(sorted.url).search,'?sort=date');
    assert.equal(provider.hasCursor(next.cursor,'a'),false,'A native browser moved to another query cannot advance an old uncached position');assert.equal(provider.hasCursor(first.cursor,'a'),true,'An observed batch remains replayable after a failed local save');assert.deepEqual(await provider.next({cursor:first.cursor,owner:'a'}),next);assert.equal(nextCalls,1);
    await assert.rejects(provider.search({term:'other',owner:'a',requestId:'first'}),e=>e.code==='KEY_REUSED');
    const empty=await provider.search({term:'empty',owner:'a'});assert.equal(empty.items.length,0);assert.equal(empty.reportedTotal,0);assert.ok(empty.emptyMessage.includes('empty'));
    await assert.rejects(provider.search({term:'blocked',owner:'a'}),e=>e.code==='SOURCE_NEEDS_VERIFICATION');
  }finally{
    await provider.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-source-adapter-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
});
