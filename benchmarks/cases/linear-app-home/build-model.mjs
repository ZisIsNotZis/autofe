// Case-specific source adaptation. No case-specific frontend implementation.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..');
const read=relative=>JSON.parse(fs.readFileSync(path.join(benchmark,relative),'utf8'));
const caseDefinition=read('cases/linear-app-home/case.json'),capture=read(caseDefinition.source.capture),captureDirectory=path.dirname(caseDefinition.source.capture);
const old=read('reference/legacy/models/linear-app/home.json'),artifacts=read('cases/linear-app-home/artifacts.json');
const oracle=read('cases/linear-app-home/source-oracle.json');
const normal=x=>x.replace(/\s+/g,' ').trim(),sourceText=normal(capture.content.text),checks=[];
const checkedText=(text,owner)=>{assert.ok(sourceText.includes(normal(text)),'Source no longer supports '+owner);checks.push({owner,kind:'source-text-present'});return text;};
const checkedDestination=(url,owner)=>{assert.ok(capture.content.links.some(a=>a.href===url),'Unobserved destination: '+url);checks.push({owner,kind:'source-destination-present',url});return url;};
const document=capture.views.find(v=>v.width===1440).document,dom=fs.readFileSync(path.join(benchmark,captureDirectory,document.artifact));assert.equal(crypto.createHash('sha256').update(dom).digest('hex'),document.sha256);
assert.equal(oracle.sourceDocumentSHA256,document.sha256);
const sourceFiles=['build-model.mjs','extract-source.py','../../source_dom.py','case.json','artifacts.json','source-oracle.json',path.relative(root,path.join(benchmark,caseDefinition.source.capture)),'../../../semantic/core.mjs','../../../semantic/reader-query.mjs','../../../semantic/temporal.mjs','../../../semantic/ui-text.mjs','../../../semantic/projection.mjs','../../../semantic/discourse-projection.mjs','../../../semantic/resources.mjs','../../../semantic/artifacts.mjs','../../../semantic/build-reader.mjs','../../../semantic/reader-app.mjs','../../../semantic/reader.css','../../../semantic/lab/style.css'];
const sources=Object.fromEntries(sourceFiles.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')]));
const model={version:'0.5',id:'product-fit-story',label:'Linear',description:'了解这套产品开发系统的定位、能力与示例，再选择进一步了解、注册或联系销售。',sources:[{id:'captured-home',url:capture.content.url,sha256:document.sha256,retrievedAt:capture.at,artifact:caseDefinition.source.capture,scope:'冻结的公开产品说明；陈述属于产品方，不是独立性能验证。'}],concepts:[],collections:[],statements:[],relations:[],tasks:[{id:'evaluate-fit',purpose:'了解产品',verb:'understand',subject:'product-proposition',fields:[],context:[],requires:[]}],assets:[],actions:[]};
const statement=(id,label,text)=>{model.statements.push({id,label,text:checkedText(text,id),source:'captured-home'});if(id!=='product-proposition')model.relations.push({id:'explains-'+id,type:'explains',from:id,to:'product-proposition'});};
checkedText(old._title.text,'product-title');
statement('product-proposition',old._title.text,old._summary.text);
for(const [i,feature]of old.beats._lines.entries()){
  const id='capability-'+(i+1),heading=capture.content.headings.find(h=>normal(h.text).replaceAll(' ','')===normal(feature._title.text).replaceAll(' ',''));assert.ok(heading,'Missing capability heading');
  const section=oracle.sections.find(s=>normal(s.heading).replaceAll(' ','')===normal(feature._title.text).replaceAll(' ',''));
  assert.ok(section&&normal(section.text).includes(normal(feature._detail.text)),'Description belongs to a different source capability');
  assert.ok(section.links.some(a=>new URL(a.href,capture.content.url).href===feature._action.to),'Destination belongs to a different source capability');
  statement(id,feature._title.text,feature._detail.text);
  assert.ok(section.features.length>0,'Inspect changed feature membership markup');
  const featureCollection=id+'-features';
  model.collections.push({id:featureCollection,label:feature._title.text+' · 相关功能',concept:'product-feature',records:section.features.map((name,n)=>({id:'feature-'+(n+1),label:name,values:{name}})),source:'captured-home',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:capture.at,description:'本次首页在该能力下列出的功能。'}});
  model.relations.push({id:'details-'+id,type:'explains',from:featureCollection,to:id});
  model.actions.push({id:'explore-'+id,subject:{statement:id},purpose:'进一步了解 '+feature._title.text,target:checkedDestination(feature._action.to,id),effect:{kind:'handoff',description:'在产品方网站继续阅读该能力的详细说明。'},source:'captured-home'});
}
assert.equal(oracle.productPrinciples.length,3,'Source product principles changed');
for(const [i,p]of oracle.productPrinciples.entries()){assert.deepEqual([...p.carriers].sort(),['desktop-benefit','mobile-carousel'],'Principle carrier set changed: '+p.headline);statement('product-principle-'+(i+1),p.fig+' '+p.headline,p.text);}
statement('product-branding',oracle.branding.headline,'Linear powers over 50,000 product teams. From ambitious startups to major enterprises.');
for(const link of oracle.branding.links){const url=new URL(link.href,capture.content.url).href;assert.ok(capture.content.links.some(a=>a.href===url||new URL(a.href,capture.content.url).href===url),'Unobserved branding destination: '+link.href);checks.push({owner:'branding-'+link.label.replace(/\s+/g,'-'),kind:'source-destination-present',url,visibility:link.hideWhen?'hide-when-'+link.hideWhen:'show-when-'+link.showWhen});}
// #1187 regression: taking the resource set from the source menu dropped every destination that had
// only ever been reachable through it. One of those was a real reader capability -- the pre-footer
// "Open app" entry into the signed-in app. The menu is the standard for WHAT IS A RESOURCE, not for
// what a reader may reach, so the login handoff is carried as its own action instead of being
// restored as a resource record (which would make the resource set disagree with the source menu).
const absolute=href=>{try{return new URL(href,capture.content.url).href}catch{return href}};
const openApp=capture.content.links.find(a=>normal(a.text)==='Open app');
assert.ok(openApp,'Source no longer offers an "Open app" entry');
for(const [id,purpose,target,effect]of [
  ['start-registration','前往注册',old._action.to,'在产品方网站继续注册。'],
  ['contact-provider-sales','联系销售',old.sales._action.to,'在产品方网站继续联系销售。'],
  ['open-app','打开应用（需登录）',absolute(openApp.href),'在产品方网站登录并打开应用。'],
])model.actions.push({id,subject:{task:'evaluate-fit'},purpose,target:checkedDestination(target,id),effect:{kind:'handoff',description:effect},source:'captured-home'});
// #955: the source states this demo board as TEXT. Carry it instead of only its bitmap.
// Every value is asserted verbatim against the frozen capture before the model is built; a
// mismatch aborts the build rather than producing a quietly empty dataset.
{
  const plain=html=>html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').split('&quot;').join('"').replace(/\s+/g,' ').trim();
  const srcHtml=fs.readFileSync(path.join(benchmark,captureDirectory,document.artifact),'utf8'),srcText=plain(srcHtml);
  const colAt=[...srcHtml.matchAll(/<span class="sc-KOGVz hsGhBc">([^<]+)<\/span><span class="sc-KOGVz dvwHH">(\d+)<\/span>/g)].map(m=>({name:m[1],count:Number(m[2]),at:m.index}));
  const seenC=new Set(),columns=colAt.filter(c=>seenC.has(c.name)?false:(seenC.add(c.name),true)).map(({name,count})=>({name,count}));
  const cardAt=[...srcHtml.matchAll(/<span class="sc-KOGVz gHBLUR">([A-Z]+-\d+)<\/span>/g)].map(m=>({id:m[1],at:m.index}));
  const titles={};
  for(const m of srcHtml.matchAll(/<span class="sc-KOGVz gHBLUR">([A-Z]+-\d+)<\/span>[\s\S]{0,4000}?<span class="sc-KOGVz iPvIJI">([^<]+)<\/span>/g))if(!titles[m[1]])titles[m[1]]=m[2];
  const columnOf=id=>{const c=cardAt.find(x=>x.id===id);if(!c)return null;const b=colAt.filter(x=>x.at<c.at);return b.length?b[b.length-1].name:null;};
  const cards=Object.keys(titles).map(id=>({id,title:titles[id],column:columnOf(id)}));
  assert.ok(columns.length>0&&cards.length>0,'Source board structure changed: extraction rule no longer matches');
  for(const c of columns)assert.ok(srcText.includes(c.name+' '+c.count),'Board column not verbatim in source: '+c.name);
  for(const c of cards){assert.ok(srcText.includes(c.id+' '+c.title),'Board card not verbatim in source: '+c.id);assert.ok(c.column,'Board card has no column in source: '+c.id);}
  model.concepts.push({id:'board-column',label:'演示看板列',properties:[{id:'name',label:'列',type:'text'},{id:'declared',label:'源上标注的项数',type:'number'}]});
  model.concepts.push({id:'board-card',label:'演示工单',properties:[{id:'ref',label:'事项号',type:'text'},{id:'title',label:'标题',type:'text'},{id:'column',label:'所在列',type:'text'}]});
  model.collections.push({id:'board-columns',label:'看板列（源上标注的项数）',concept:'board-column',source:'source-capability-example-1',order:{kind:'unordered'},
    coverage:{kind:'partial',asOf:artifacts[0].at,description:'只含源上可见的列标题与列计数；被折叠的工单未计入。'},
    records:columns.map(c=>({id:'column-'+c.name.toLowerCase().replace(/\s+/g,'-'),label:String(c.count),values:{name:c.name,declared:c.count}}))});
  model.collections.push({id:'board-cards',label:'看板上的工单（源上可见的）',concept:'board-card',source:'source-capability-example-1',order:{kind:'unordered'},
    coverage:{kind:'partial',asOf:artifacts[0].at,description:'只含源上可见的工单卡片；列表已折叠的其余工单不在内，标题按源上省略号原样保留。'},
    records:cards.map(c=>({id:'card-'+c.id.toLowerCase(),label:c.title,values:{ref:c.id,title:c.title,column:c.column}}))});
  model.relations.push({id:'details-board-columns',type:'explains',from:'board-columns',to:'capability-1'});
  model.relations.push({id:'details-board-cards',type:'explains',from:'board-cards',to:'capability-1'});
  checks.push({owner:'board',kind:'source-text-present',columns:columns.length,cards:cards.length});
}
for(const artifact of artifacts){
  assert.notEqual(artifact.visualInspection,'pending','Inspect the actual source artifact before using it');
  assert.notEqual(artifact.uri,'sha256:7d7400f5629dfa1bad37b49d481338b0d0703a042b1e73c11631d893c39a6568','Rejected blank capture');
  const sourceBytes=fs.readFileSync(path.join(root,artifact.witness.domArtifact));assert.equal(crypto.createHash('sha256').update(sourceBytes).digest('hex'),artifact.witness.domSHA256);
  if(artifact.subject){const owner=model.statements.find(s=>s.id===artifact.subject.statement);assert.ok(owner&&normal(owner.label).replaceAll(' ','')===normal(artifact.witness.heading).replaceAll(' ',''),'Illustration belongs to a different source capability');}
  const source='source-'+artifact.id;model.sources.push({id:source,url:artifact.sourceURL,sha256:artifact.witness.domSHA256,retrievedAt:artifact.at,artifact:artifact.witness.domArtifact,scope:'产品方展示的产品示例，不是访客当前的业务状态。'});
  model.assets.push({id:artifact.id,subject:artifact.subject??{statement:'product-proposition'},label:artifact.label??'产品中的协作示例',description:artifact.description??'围绕需求展开讨论，由代理协助处理并提出代码变更的工作区示例。',mediaType:artifact.mediaType,uri:artifact.uri,source});
}
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').slice(0,16),property=(id,label,type='text')=>({id,label,type});
const collection=(id,label,concept,records,by,direction='ascending')=>({id,label,concept,records,source:'captured-home',order:by==='date'?{by,direction,meaning:'按原站标注的发布日期倒序。'}:{kind:'unordered'},coverage:{kind:'snapshot',asOf:capture.at,description:'本次首页快照中的'+label+'。'}});
model.concepts.push({id:'product-feature',label:'产品功能',properties:[property('name','功能名称')]});
model.concepts.push({id:'customer-quotation',label:'具名用户反馈',properties:[property('author','说话人'),property('affiliation','职务与组织'),property('quote','评价')]},{id:'product-release',label:'产品更新',properties:[property('title','更新主题'),property('summary','更新说明'),property('date','原站发布日期','date')]},{id:'provider-resource',label:'产品方资源',properties:[property('name','资源名称'),property('group','原站分组')]});
const quoteRecords=oracle.customerQuotes.map(q=>{const id='quote-'+hash(q.url+q.author+q.quote);model.actions.push({id:'read-'+id,subject:{collection:'customer-feedback',record:id},purpose:'阅读相关客户故事',target:checkedDestination(q.url,id),effect:{kind:'handoff',description:'在产品方网站阅读这位客户的使用故事。'},source:'captured-home'});return {id,label:q.author,values:{author:q.author,affiliation:q.affiliation,quote:q.quote}};});
const releaseRecords=oracle.releaseRecords.map(r=>{const id='release-'+hash(r.url);model.actions.push({id:'read-'+id,subject:{collection:'product-releases',record:id},purpose:'阅读完整更新说明',target:checkedDestination(r.url,id),effect:{kind:'handoff',description:'在产品方网站继续阅读这次更新的详细说明。'},source:'captured-home'});return {id,label:r.title,values:{title:r.title,summary:r.summary,date:r.date}};});
model.collections.push(collection('customer-feedback','客户反馈','customer-quotation',quoteRecords,'author'),collection('product-releases','产品更新','product-release',releaseRecords,'date','descending'));
for(const id of ['customer-feedback','product-releases'])model.relations.push({id:'evidence-'+id,type:'supports',from:id,to:'product-proposition'});
// #1187 (Q8): the resource collection is the SOURCE's own resource menu, not "every captured link
// minus the links that another part of the model already points at". The subtraction dropped four
// real menu entries (Intake/Plan/AI/Build were reachable as capability destinations, so they were
// taken for duplicates), let four non-menu links in (bare URLs, `Open app`, `NewLoops →`), and
// collapsed `/legal`, which the source lists twice under two different groups, into one record.
const capturedDestinations=new Set(capture.content.links.map(a=>absolute(a.href)).filter(url=>/^https?:/.test(url)&&!url.endsWith('#skip-nav')));
const oracleResources=oracle.resourceGroups.flatMap(group=>group.links.map(link=>({group:group.label,label:link.label,href:absolute(link.href)})));
// Every menu entry the source states must exist in the capture, or the oracle and the capture have
// drifted apart and neither can be used as the standard.
for(const entry of oracleResources)assert.ok(capturedDestinations.has(entry.href),'Source resource menu entry was not captured: '+entry.group+' / '+entry.label+' -> '+entry.href);
const resourceRecords=oracleResources.map(entry=>{
  // The identity includes the group: `/legal` is listed twice by the source, once as Resources ▸
  // Legal and once as Legal ▸ Other Policies, and both are answers to "what resources are there".
  const observed=capture.content.links.find(a=>absolute(a.href)===entry.href),name=entry.label||observed?.text||entry.href,id='resource-'+hash(entry.group+'|'+name+'|'+entry.href);
  model.actions.push({id:'visit-'+id,subject:{collection:'provider-resources',record:id},purpose:'查看 '+name,target:entry.href,effect:{kind:'handoff',description:'前往相关网站继续了解。'},source:'captured-home'});
  return {id,label:name,values:{name,group:entry.group}};
});
// Two-way comparison, in both directions, against the oracle rather than against this function's
// own output: a menu entry with no record is a loss, and a record with no menu entry is an invention.
const resourceKey=r=>r.group+'\u0000'+r.name;
assert.deepEqual(resourceRecords.map(r=>resourceKey({group:r.values.group,name:r.values.name})).sort(),oracleResources.map(e=>resourceKey({group:e.group,name:e.label})).sort(),'Provider resources must match the source menu exactly, in both directions');
const outsideMenu=[...capturedDestinations].filter(url=>!oracleResources.some(entry=>entry.href===url));
model.collections.push(collection('provider-resources','帮助、产品与条款资源（按源上分组）','provider-resource',resourceRecords,'name'));
model.collections.at(-1).coverage={kind:'snapshot',asOf:capture.at,description:'源上资源菜单的全部条目及其原站分组；不在该菜单中的外部链接（例如登录入口）不计入本集合，另记于报告。'};
model.tasks.push({id:'find-provider-resources',purpose:'查找资源',verb:'lookup',subject:'provider-resources',fields:['name','group'],context:[],requires:[]});
const verdict=validate(model);assert.equal(verdict.ok,true,JSON.stringify(verdict.errors));
const outputs={'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{artifactsDirectory:path.join(benchmark,'artifacts'),appearance:{scheme:'dark'}})};
for(const [file,expected]of Object.entries(sources))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),expected,'Inputs changed during build: '+file);
for(const [file,bytes]of Object.entries(outputs))fs.writeFileSync(path.join(root,file),bytes);
const migrated=new Set(model.actions.map(a=>a.target)),sourceTargets=[...new Set(capture.content.links.map(a=>a.href).filter(url=>/^https?:/.test(url)&&!url.endsWith('#skip-nav')))];
const outputHashes=Object.fromEntries(['model.json','prototype.html'].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')]));
const report={sources,artifacts:outputHashes,status:'partial-prototype',sourceDocumentSHA256:document.sha256,checks,implemented:['product-claims','three product principles carried by both desktop benefit blocks and the mobile carousel','four-capability-explanations with source-owned destinations','five source-owned product demonstration artifacts','source-owned customer quotes and dated release records','prefooter branding headline with its four visibility-scoped destinations','primary and auxiliary external handoffs'],remaining:['the prefooter "Open app" entry is carried as its own login handoff (action `open-app`), not as a provider resource, because the source resource menu does not list it; what happens after sign-in is outside this prototype','full independent ownership/negative checks and task coverage','presentation quality against the source and across contexts'],unrepresentedSourceDestinations:sourceTargets.filter(url=>!migrated.has(url)),outsideSourceMenuDestinations:outsideMenu};
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:true,status:report.status,statements:model.statements.length,assets:model.assets.length,actions:model.actions.length,remainingDestinations:report.unrepresentedSourceDestinations.length}));
