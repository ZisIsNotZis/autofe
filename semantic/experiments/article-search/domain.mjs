// Existing business input/operation/result contracts, with a source backend adapter.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {canonical,validHandoffTarget} from '../../core.mjs';
import {validInstant} from '../../temporal.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {Rejection,beginCommand,finishCommand} from '../../workflow/protocol.mjs';
const policy=fs.readFileSync(new URL('./POLICY.md',import.meta.url),'utf8'),hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const modes=['live','recorded'];
function checkPage(page,term,ordering,{allowNoNew=false}={}){
  if(!page||page.term!==term||page.ordering!==ordering||!Array.isArray(page.items)||typeof page.moreOffered!=='boolean'||(page.reportedTotal!==null&&(!Number.isSafeInteger(page.reportedTotal)||page.reportedTotal<0))||(page.cursor!==null&&typeof page.cursor!=='string'))throw new Rejection('INVALID_SOURCE','来源结果未满足本次查询契约，未更新资料。',502);
  if(new Set(page.items.map(i=>i.id)).size!==page.items.length||page.items.some(i=>typeof i.id!=='string'||!i.id||['title','summary','publishedLabel','url'].some(k=>typeof i[k]!=='string')||!i.title||!validHandoffTarget(i.url)||!/^https?:/i.test(i.url)))throw new Rejection('INVALID_SOURCE','来源文章身份或内容不可核对，未更新资料。',502);
  const s=page.source;if(!s||['url','sha256','retrievedAt','artifact','scope'].some(k=>typeof s[k]!=='string'||!s[k].trim())||!/^https?:/.test(s.url)||!validHandoffTarget(s.url)||!/^[a-f0-9]{64}$/.test(s.sha256)||!validInstant(s.retrievedAt))throw new Rejection('INVALID_SOURCE','来源依据不完整，未更新资料。',502);
  if(!allowNoNew&&!page.items.length&&!page.emptyMessage&&page.reportedTotal!==0)throw new Rejection('INVALID_SOURCE','没有明确空结果依据。',502);
  return page;
}
export function createArticleSearchDomain({provider}){
  if(!provider||!modes.includes(provider.mode)||['search','next','hasCursor'].some(k=>typeof provider[k]!=='function'))throw Error('Invalid article source provider');
  const initialState=now=>({domain:'article-search',format:1,revision:0,createdAt:now,updatedAt:now,actors:[{id:'reader-a',label:'读者甲'},{id:'reader-b',label:'读者乙'}],queries:{},events:[],receipts:[]});
  function assertState(state){
    if(state?.domain!=='article-search'||state.format!==1||!Number.isSafeInteger(state.revision)||state.revision<0||!Array.isArray(state.actors)||state.events?.length!==state.revision||state.receipts?.length!==state.revision||!state.queries||typeof state.queries!=='object')throw Error('Invalid search state');
    if(new Set(state.actors.map(a=>a.id)).size!==state.actors.length||state.actors.some(a=>!a.id||!a.label)||state.events.some((e,i)=>e.revision!==i+1||!state.actors.some(a=>a.id===e.actorId)))throw Error('Invalid search actor or event ledger');
    for(const [actor,q]of Object.entries(state.queries)){if(!state.actors.some(a=>a.id===actor)||q.owner!==actor||!q.id||!modes.includes(q.mode)||!Number.isSafeInteger(q.revision)||q.revision<1||!Array.isArray(q.pages)||!q.pages.length||!Array.isArray(q.items)||new Set(q.items.map(r=>r.id)).size!==q.items.length||q.items.some(r=>!q.pages[r.sourceIndex]))throw Error('Invalid private search context');}
    for(const r of state.receipts)if(!state.events.some(e=>e.revision===r.receipt?.revision&&e.actorId===r.actorId&&e.queryId===r.receipt.record))throw Error('Search receipt/event mismatch');return true;
  }
  function snapshot(state,actorId){assertState(state);const actor=state.actors.find(a=>a.id===actorId);if(!actor)throw Error('Unknown reader');const q=state.queries[actorId];return {actor,revision:q?.revision??0,query:q?{id:q.id,keyword:q.keyword,ordering:q.ordering,items:q.items,pages:q.pages,reportedTotal:q.reportedTotal,moreOffered:q.moreOffered,sourceMode:q.mode}:null,providerMode:provider.mode};}
  function modelFor(state,actorId,now=new Date().toISOString(),origin='http://127.0.0.1:4191'){
    const data=snapshot(state,actorId),q=state.queries[actorId],source='reading-context',knowledge={version:'0.5',id:'public-article-reading',label:'公开文章检索',description:provider.mode==='recorded'?'当前是已保存的 36氪检索资料回放，不是实时搜索。':'从公开来源检索文章，保留本次查询、结果顺位与来源，不在来源网站发布内容。',sources:[{id:source,url:origin+'/api/snapshot',sha256:hash(canonical(data)),retrievedAt:now,artifact:'article-search-session.json',scope:'仅当前演示读者的查询和已取得资料；不包含其他读者的查询。'},{id:'policy',url:origin+'/policy',sha256:hash(policy),retrievedAt:now,artifact:'article-search/POLICY.md',scope:'本地阅读会话、来源可用性与显式回放边界。'}],concepts:[],collections:[],statements:[],relations:[],tasks:[],assets:[],actions:[]};
    const statement=(id,label,text,sourceId=source)=>knowledge.statements.push({id,label,text,source:sourceId});
    if(q){
      const canContinue=Boolean(q.cursor&&provider.hasCursor(q.cursor,actorId));
      q.pages.forEach((p,i)=>knowledge.sources.push({id:'observed-page-'+i,...p.source}));
      statement('query-context','本次查询','关键词“'+q.keyword+'”，按来源的相关性顺位取得 '+q.items.length+' 条。'+(q.reportedTotal===null?'来源总数尚未确认。':'来源报告 '+q.reportedTotal+' 条匹配，已取得条目不代表全部结果。')+(q.mode==='recorded'?'当前展示为明确标记的录制回放。':'')+(q.mode==='recorded'&&!q.cursor&&q.moreOffered?'本次可回放批次已结束，不是来源的全部结果。':'')+(q.cursor&&!canContinue?'本地续取会话已失效，已取得资料仍保留，可重新检索。':''));
      knowledge.concepts.push({id:'article',label:'公开文章',properties:[{id:'title',label:'文章',type:'text'},{id:'summary',label:'摘要',type:'text'},{id:'published',label:'来源显示的发表时间',type:'text'},{id:'rank',label:'来源顺位',type:'number',unit:'位'}]});
      knowledge.collections.push({id:'articles',label:'本次已取得的文章',concept:'article',source,order:{by:'rank',direction:'ascending',meaning:'来源在本次相关性检索中提供的先后，不从日期推断排序分数。'},coverage:{kind:q.items.length?'partial':'snapshot',asOf:q.pages.at(-1).source.retrievedAt,description:q.items.length?'仅本次已取得的结果；来源总数与当前条目数分别说明，不声称完整外部语料。':'来源明确返回本次词的空结果，不是网络失败，也不推出全站没有相关文章。'},records:q.items.map((r,i)=>({id:r.id,label:r.title,values:{title:r.title,summary:r.summary,published:r.publishedLabel,rank:i+1}}))});
      for(const item of q.items)knowledge.actions.push({id:'read-'+hash(item.id),subject:{collection:'articles',record:item.id},purpose:'阅读这篇文章',target:item.url,effect:{kind:'handoff',description:'在文章所属网站继续阅读。'},source:'observed-page-'+item.sourceIndex});
      knowledge.tasks.push({id:'read-results',purpose:'阅读本次检索结果',verb:'lookup',subject:'articles',fields:['title','summary','published'],context:['query-context'],requires:[]});
    }else{statement('start-reading','从一个信息问题开始','输入关键词，请求来源返回相关公开文章。尚未检索，不将未取得资料当作空结果。');knowledge.tasks.push({id:'prepare-reading',purpose:'开始查找文章',verb:'understand',subject:'start-reading',fields:[],context:[],requires:[]});}
    const canContinue=Boolean(q?.cursor&&provider.hasCursor(q.cursor,actorId));
    const model={version:'0.6',knowledge,actor:{id:data.actor.id,label:data.actor.label},revision:data.revision,relationships:[],commands:[{id:'search-articles',purpose:'查找公开文章',input:[{id:'keyword',label:'关键词',type:'text',required:true,minLength:1,maxLength:80}],availability:{allowed:true,reason:provider.mode==='recorded'?'可使用已保存的“人工智能”或“数据可视化”样本。':provider.description},outcome:{code:'articles-observed',description:'展示取得的文章，保留本次检索条件。'},constraints:[]},{id:'continue-results',purpose:'继续取得本次结果',input:[],availability:{allowed:canContinue,reason:canContinue?'沿当前服务端保存的位置取得下一批。':q?'本地来源位置不可继续，或录制样本已用完；这不代表外部语料已完整取得。':'请先发起检索。'},outcome:{code:'more-articles-observed',description:'追加本次查询的新结果，保留此前资料。'},constraints:[]}]};
    const verdict=validateModel(model);if(!verdict.ok)throw Error('Invalid article reading model: '+canonical(verdict.errors));return model;
  }
  async function execute(state,actorId,request,now){
    assertState(state);const previous=state.queries[actorId],start=beginCommand({...state,revision:previous?.revision??0},actorId,request);
    if(start.replay)return {...start.replay,state};
    const model=modelFor(state,actorId,now),inputs=validateInputs(model,request.commandId,request.inputs);if(!inputs.ok)throw new Rejection('INVALID_INPUT','请核对检索输入。',422,inputs.errors);
    const command=model.commands.find(c=>c.id===request.commandId);if(!command?.availability.allowed)throw new Rejection('NOT_AVAILABLE',command?.availability.reason??'未知操作。',422);
    const next=structuredClone(state);let q,items;
    if(request.commandId==='search-articles'){
      const result=checkPage(await provider.search({term:inputs.inputs.keyword,ordering:'relevance',owner:actorId,requestId:request.idempotencyKey}),inputs.inputs.keyword,'relevance');items=result.items;
      q={id:'query-'+crypto.randomUUID(),owner:actorId,mode:provider.mode,revision:(previous?.revision??0)+1,keyword:inputs.inputs.keyword,ordering:'relevance',items:items.map(r=>({...r,sourceIndex:0})),pages:[{source:result.source}],cursor:result.cursor,reportedTotal:result.reportedTotal,moreOffered:result.moreOffered};
    }else{
      const result=checkPage(await provider.next({cursor:previous.cursor,owner:actorId}),previous.keyword,previous.ordering,{allowNoNew:true}),seen=new Set(previous.items.map(r=>r.id));items=result.items.filter(r=>!seen.has(r.id));if(result.items.length&&!items.length&&result.moreOffered)throw new Rejection('SOURCE_REQUERY_REQUIRED','来源没有新增条目，请重新检索。',422);
      q=structuredClone(previous);q.revision++;q.items.push(...items.map(r=>({...r,sourceIndex:q.pages.length})));q.pages.push({source:result.source});q.cursor=result.cursor;q.moreOffered=result.moreOffered;if(result.reportedTotal!==null)q.reportedTotal=result.reportedTotal;
    }
    next.queries[actorId]=q;const description=(provider.mode==='recorded'?'回放来源样本：':'已取得来源结果：')+(request.commandId==='search-articles'?'“'+q.keyword+'”共 '+items.length+' 条。':'新增 '+items.length+' 条，当前共 '+q.items.length+' 条。');const completed=finishCommand(state,next,actorId,request,{record:q.id,description,event:{queryId:q.id,operation:request.commandId}},now);modelFor(completed.state,actorId,now);return completed;
  }
  return {id:'article-search',defaultActor:'reader-a',policy,initialState,assertState,snapshot,modelFor,execute,actorRoster:state=>state.actors.map(a=>({id:a.id,label:a.label}))};
}
