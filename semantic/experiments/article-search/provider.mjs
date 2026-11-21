// Source-specific backend adapter. The generated frontend never sees selectors,
// gateway signatures, browser sessions or opaque source continuation tokens.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchBrowser} from '../../test-browser.mjs';
import {Rejection} from '../../workflow/protocol.mjs';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const unavailable=message=>new Rejection('SOURCE_UNAVAILABLE',message,503);
async function observeNetwork(browser,origin){
  const requests=new Map(),events=[];
  browser.onEvent('Network.requestWillBeSent',({requestId,request})=>{
    const url=new URL(request.url);if(!['gateway.36kr.com',new URL(origin).hostname].includes(url.hostname)||!url.pathname.includes('/search/'))return;
    let params;try{params=JSON.parse(request.postData??'{}').param;}catch{}
    requests.set(requestId,{params,status:null,url:url.origin+url.pathname});
  });
  browser.onEvent('Network.responseReceived',({requestId,response})=>{const item=requests.get(requestId);if(item)item.status=response.status;});
  browser.onEvent('Network.loadingFailed',({requestId,errorText})=>{const item=requests.get(requestId);if(item){events.push({...item,error:errorText});requests.delete(requestId);}});
  browser.onEvent('Network.loadingFinished',async({requestId})=>{
    const item=requests.get(requestId);if(!item)return;
    try{const response=await browser.send('Network.getResponseBody',{requestId}),text=response.base64Encoded?Buffer.from(response.body,'base64').toString('utf8'):response.body;if(text.length>2000000)throw Error('Source response exceeds observation bound');events.push({...item,result:JSON.parse(text),responseText:text});}
    catch(error){events.push({...item,error:String(error)});}finally{requests.delete(requestId);}
  });
  await browser.send('Network.enable',{maxPostDataSize:65536});return events;
}
async function writeOnce(file,bytes){try{await fs.writeFile(file,bytes,{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;const original=await fs.readFile(file);if(!original.equals(Buffer.from(bytes)))throw Error('Refusing to overwrite changed source evidence');}}
function observePage(){
  const text=e=>e?.textContent.replace(/\s+/g,' ').trim()??'';
  const rows=[...document.querySelectorAll('.article-item-title')].map(a=>{
    const item=a.closest('.kr-flow-article-item'),url=new URL(a.href),match=/^\/p\/(\d+)\/?$/.exec(url.pathname);
    if(!item||!match||!['36kr.com','www.36kr.com'].includes(url.hostname))throw Error('Unrecognized public article identity');
    const image=item.querySelector('img');return {id:match[1],title:text(a),summary:text(item.querySelector('.article-item-description')),publishedLabel:text(item.querySelector('.kr-flow-bar-time')),url:a.href,imageURL:image?.getAttribute('data-src')||image?.currentSrc||null};
  });
  const empty=document.querySelector('.kr-search-nodata'),more=document.querySelector('.kr-loading-more-button.show');
  return {url:location.href,title:document.title,items:rows,empty:empty&&empty.getClientRects().length?text(empty):null,ordering:text(document.querySelector('.filter-tab .active')),moreOffered:Boolean(more?.getClientRects().length&&getComputedStyle(more).visibility!=='hidden')};
}
export function createPublicArticleProvider({directory,proxy=process.env.AUTOFE_BROWSER_PROXY,origin='https://36kr.com'}={}){
  if(!directory)throw Error('An explicit source observation directory is required');
  const base=new URL(origin);if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.pathname!=='/')throw Error('Invalid public source base address');
  const sessions=new Map(),clients=new Map(),cursors=new Map(),searchRequests=new Map();let closed=false;
  const page=browser=>browser.evaluate('('+observePage.toString()+')()');
  async function ready(browser){
    try{await browser.wait('Boolean(document.querySelector(".article-item-title")||document.querySelector(".kr-search-nodata"))||document.body?.innerText.includes("请完成下列验证")',{timeout:30000});}
    catch(error){const text=await browser.evaluate('document.body?.innerText??""').catch(()=>'');if(text.includes('安全检测'))throw new Rejection('SOURCE_NEEDS_VERIFICATION','来源要求验证，未将验证页当作空结果；此前资料保留。',422);throw unavailable('来源未提供可核对的结果，未更新此前资料。');}
    if(!await browser.evaluate('Boolean(document.querySelector(".article-item-title")||document.querySelector(".kr-search-nodata"))'))throw new Rejection('SOURCE_NEEDS_VERIFICATION','来源要求人工验证；请到原站继续，未把此状态当作空结果。',422);
  }
  async function capture(session,{newOnly=false,event=null}={}){
    const observed=await page(session.browser),expectedPath='/search/articles/'+session.term;
    if(decodeURIComponent(new URL(observed.url).pathname)!==expectedPath)throw unavailable('来源没有停留在本次检索地址，未将其当作有效结果。');
    if(!observed.items.length&&!observed.empty?.includes(session.term))throw unavailable('来源未给出可核对的结果或明确空结果。');
    if(new Set(observed.items.map(r=>r.id)).size!==observed.items.length)throw unavailable('来源结果身份重复，未确认本页。');
    const items=newOnly?observed.items.filter(r=>!session.seen.has(r.id)):observed.items;
    if(newOnly&&!items.length&&event?.result?.data?.hasNextPage)throw new Rejection('SOURCE_REQUERY_REQUIRED','来源本页没有新增结果，请重新检索后继续。',422);
    const at=new Date().toISOString(),dom=await session.browser.evaluate('document.documentElement.outerHTML'),domSHA256=hash(dom);
    await fs.mkdir(directory,{recursive:true});await writeOnce(path.join(directory,domSHA256+'.html'),dom);
    let responseEvidence=null;if(event?.responseText){const sha256=hash(event.responseText);await writeOnce(path.join(directory,sha256+'.response.json'),event.responseText);responseEvidence={artifact:sha256+'.response.json',sha256,representation:'decoded response text, UTF-8'};}
    const metadata={term:session.term,ordering:session.ordering,observedOrdering:observed.ordering||null,items,emptyMessage:observed.empty,moreOffered:event?Boolean(event.result.data.hasNextPage):observed.moreOffered,reportedTotal:event?.result?.data?.totalNum??(observed.empty?0:null),at,url:observed.url,document:{artifact:domSHA256+'.html',sha256:domSHA256},responseEvidence};
    const bytes=JSON.stringify(metadata,null,2)+'\n',sha256=hash(bytes);await writeOnce(path.join(directory,sha256+'.json'),bytes);
    for(const item of observed.items)session.seen.add(item.id);
    session.hasMore=metadata.moreOffered;
    const cursor=session.hasMore?crypto.randomUUID():null;if(cursor)cursors.set(cursor,{session,result:null});session.currentCursor=cursor;
    return {...metadata,cursor,source:{url:observed.url,sha256,retrievedAt:at,artifact:path.join(directory,sha256+'.json'),scope:'公开检索页面实际显示的结果；顺位来自来源选择的排序，不推断相关性算法。仅本次已取得条目，不是全部外部语料。'}};
  }
  async function waitForEvent(session,before){
    const deadline=Date.now()+30000;let event;
    do{event=session.events.slice(before).find(e=>e.params?.searchWord===session.term);if(event)break;await sleep(50);}while(Date.now()<deadline);
    if(!event||event.status!==200||event.result?.code!==0||!Array.isArray(event.result.data?.itemList))throw unavailable('来源检索服务未返回成功的结构化结果，保留先前资料。');
    const ids=event.result.data.itemList.map(r=>String(r.itemId));
    await session.browser.wait('('+observePage.toString()+')().items.map(r=>r.id).join("|").includes('+JSON.stringify(ids.join('|'))+')',{timeout:30000});
    return event;
  }
  return {
    mode:'live',description:'向公开来源发起检索；服务验证或网络失败不会被替换为录制数据或空结果。',
    hasCursor:(cursor,owner)=>{const entry=cursors.get(cursor);return Boolean(entry&&(entry.result||entry.session.active)&&(owner===undefined||entry.session.owner===owner));},
    async search({term,ordering='relevance',owner='local-reader',requestId=crypto.randomUUID()}){
      if(closed)throw Error('Provider closed');
      if(typeof term!=='string'||!term.trim()||Array.from(term.trim()).length>80||/[\u0000-\u001f\u007f]/.test(term)||!['relevance','published'].includes(ordering))throw new Rejection('BAD_SEARCH','请提供 1–80 字的检索词及有效排序。',422);
      term=term.trim();const requestKey=owner+':'+requestId,intent=JSON.stringify({term,ordering}),previous=searchRequests.get(requestKey);
      if(previous){if(previous.intent!==intent)throw new Rejection('KEY_REUSED','The source request key belongs to different search parameters.',409);return structuredClone(previous.result);}
      let client=clients.get(owner);if(!client){const browser=await launchBrowser({proxy});try{client={browser,events:await observeNetwork(browser,origin),current:null};clients.set(owner,client);}catch(error){await browser.close();throw error;}}
      if(client.current)client.current.active=false;
      const browser=client.browser,session={id:crypto.randomUUID(),owner,term,ordering,browser,events:client.events,seen:new Set(),hasMore:false,active:true};client.current=session;
      try{
        // The actual source control navigates to ?sort=date; it is not an XHR
        // in the old document. Use that observed public address directly.
        await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:base.origin+'/search/articles/'+encodeURIComponent(term)+(ordering==='published'?'?sort=date':'')});await ready(browser);
        const initial=await page(browser);
        if(initial.items.length&&initial.ordering!==(ordering==='published'?'发布时间':'相关性'))throw unavailable('来源没有应用请求的排序。');
        const result=await capture(session);
        sessions.set(session.id,session);searchRequests.set(requestKey,{intent,result});return structuredClone(result);
      }catch(error){session.active=false;throw error;}
    },
    async next({cursor,owner='local-reader'}){
      const entry=cursors.get(cursor),session=entry?.session;if(!session||session.owner!==owner)throw new Rejection('SOURCE_REQUERY_REQUIRED','The source continuation is unavailable for this reader.',422);
      if(entry.result)return structuredClone(entry.result);
      if(!session.active||cursor!==session.currentCursor)throw new Rejection('SOURCE_REQUERY_REQUIRED','The source session expired; start a fresh search.',422);
      try{
        const current=await page(session.browser);if(!current.moreOffered)throw unavailable('The source no longer offers continuation.');
        const before=session.events.length;await session.browser.click('.kr-loading-more-button.show');const event=await waitForEvent(session,before),result=await capture(session,{newOnly:true,event});entry.result=result;return structuredClone(result);
      }catch(error){session.active=false;throw new Rejection('SOURCE_REQUERY_REQUIRED','Continuation was not confirmed; previous results remain available. Start a fresh search. '+error.message,422);}
    },
    async close(){closed=true;for(const session of sessions.values())session.active=false;const all=[...clients.values()];clients.clear();sessions.clear();cursors.clear();searchRequests.clear();const results=await Promise.allSettled(all.map(client=>client.browser.close()));const failures=results.filter(r=>r.status==='rejected');if(failures.length)throw new AggregateError(failures.map(r=>r.reason),'Source browser cleanup failed');}
  };
}
