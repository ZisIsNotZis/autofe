// A learning story composed from the existing language; no article or code-block primitive.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const inputs=['build-model.mjs','extract-source.py','capture-artifacts.py','resolve-references.py','resolved-references.json','../../source_dom.py','case.json','source-oracle.json','artifacts.json','transcriptions.json',...['core.mjs','temporal.mjs','ui-text.mjs','projection.mjs','discourse-projection.mjs','resources.mjs','artifacts.mjs','build-reader.mjs','inline-json.mjs','reader-query.mjs','reader-app.mjs','reader.css','lab/style.css'].map(p=>'../../../semantic/'+p)];
const fingerprints=()=>{const c=read(path.join(root,'case.json')),m=read(path.join(benchmark,c.source.capture)),d=m.views.find(v=>v.width===1440).document;return Object.fromEntries([...inputs,path.relative(root,path.join(benchmark,c.source.capture)),path.relative(root,path.join(benchmark,path.dirname(c.source.capture),d.artifact))].map(file=>[file,hash(fs.readFileSync(path.join(root,file)))]));},sources=fingerprints();
const definition=read(path.join(root,'case.json')),capture=read(path.join(benchmark,definition.source.capture)),oracle=read(path.join(root,'source-oracle.json')),assets=read(path.join(root,'artifacts.json')),transcriptions=read(path.join(root,'transcriptions.json')),document=capture.views.find(v=>v.width===1440).document;
assert.equal(document.sha256,oracle.sourceDocumentSHA256);assert.equal(hash(fs.readFileSync(path.join(benchmark,path.dirname(definition.source.capture),document.artifact))),document.sha256);assert.equal(assets.length,4);assert.equal(oracle.methods.length,2);
const source='published-guide',model={version:'0.5',id:'dark-image-adaptation',label:'Markdown 图片与深色模式',description:'依据原文理解 VLOOK 图片适配的两种方式、对应语法及效果，并继续查阅参考资料。',sources:[{id:source,url:capture.content.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:'依据 MaxChow 于 '+oracle.publishedDate+' 发布的公开文章及其示例图片；语法由已目检的原图转写，工具性质与许可为作者的说明。'}],concepts:[],collections:[],statements:[],relations:[],tasks:[],assets:[],actions:[]};
const statement=(id,label,text,sourceId=source)=>model.statements.push({id,label,text,source:sourceId}),edge=(id,type,from,to)=>model.relations.push({id,type,from,to}),property=(id,label,type='text',extra={})=>({id,label,type,...extra});
statement('choose-adaptation','为 Markdown 图片选择夜间适配方式','原文介绍了反色与替换两种方式：前者改变图片颜色，后者在夜间使用另一张图片。应根据图像特点和期望效果选择。');
statement('tool-scope','先确认工具范围','这篇指南讨论 Typora 与 VLOOK 的配合使用。作者将 VLOOK 介绍为 Typora 主题包及面向导出 HTML 的增强插件，并称其采用 MIT 许可。');edge('scope-for-learning','qualifies','tool-scope','choose-adaptation');
statement('invert-method','反色：黑白灰图像的选择','文章题注说反色效果「一般适合黑/灰白图片」；反色的语法图里写的是「特别适合『黑/白/灰』类型的图片」，两处都只是适合、不是强制。可按实际图像效果选择。');
statement('replacement-method','替换：使用指定的夜间图片','文章题注说替换效果「一般适合彩色图片」，是作者给的经验性适用、不是资格约束。除指定普通图片外，示例还列出可选的高清屏图片集合参数。');edge('invert-explains-choice','explains','invert-method','choose-adaptation');edge('replacement-explains-choice','explains','replacement-method','choose-adaptation');edge('compare-adaptations','contrasts','invert-method','replacement-method');
model.concepts.push({id:'adaptation-method',label:'图片适配方式',properties:[property('name','适配方式'),property('imageKind','来源对适用图像的说明'),property('sourceBasis','题注原句'),property('figureSuitability','语法图里的说法')]},{id:'image-url-parameter',label:'图片地址参数',properties:[property('name','参数'),property('example','原图示例'),property('method','适配方式','reference',{collection:'adaptation-methods'}),property('usage','用途与使用说明')]});
const collection=(id,label,concept,records)=>model.collections.push({id,label,concept,records,source,order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:capture.at,description:'根据该篇文章及所链接示例图整理的'+label+'。'}});
// #1571: the source states, for EACH method, which images it suits. That statement is the one thing a
// reader who arrives with a picture rather than a field name needs, so it becomes an askable field with
// the source's own words as its value. Nothing here maps "colour" to a method: each record's value is
// read out of that method's own result caption (artifacts.json) and its own syntax figure
// (transcriptions.json), so a caption that changed would change the record.
const suitability=method=>{
  const caption=assets.find(a=>a.purpose==='result'&&a.method.includes(method))?.caption;
  assert.ok(caption,'no frozen result caption for '+method);
  const kind=/（一般适合(.+?)图片）/.exec(caption)?.[1];
  assert.ok(kind,'the frozen result caption no longer states general suitability for '+method);
  const parameters=transcriptions.parameters.filter(parameter=>parameter.method===({反色:'inversion',替换:'replacement'})[method]);
  assert.ok(parameters.length,'no inspected transcription for '+method);
  const special=parameters.map(parameter=>/([^。；]*特别适合[^。；]*)/.exec(parameter.usage??'')?.[1]).find(Boolean);
  return {kind,basis:'一般适合'+kind+'图片',figure:special?'语法示例图：'+special.replace(/^原图/,''):'语法示例图没有给出适用图像的说明'};
};
collection('adaptation-methods','文中讨论的适配方式','adaptation-method',[['inversion','反色'],['replacement','替换']].map(([id,label])=>{const facts=suitability(label);return {id,label,values:{name:label,imageKind:facts.kind,sourceBasis:facts.basis,figureSuitability:facts.figure}};}));
collection('image-parameters','图片地址参数示例','image-url-parameter',transcriptions.parameters.map(parameter=>{
  const evidence=assets.find(a=>a.id===parameter.sourceAsset);assert.equal(evidence?.visualInspection,'inspected');assert.equal(evidence.uri,parameter.sourceURI);assert.equal(evidence.sourceDocumentSHA256,document.sha256);
  return {id:parameter.id,label:parameter.name,values:{name:parameter.name,example:parameter.example,method:parameter.method,usage:parameter.usage}};
}));edge('parameters-support-guide','supports','image-parameters','choose-adaptation');
for(const asset of assets){
  assert.equal(asset.visualInspection,'inspected');assert.equal(asset.sourceDocumentSHA256,document.sha256);assert.equal(hash(fs.readFileSync(path.join(benchmark,asset.artifact))),asset.uri.slice(7));const method=oracle.methods.findIndex(m=>m.heading===asset.method);assert.ok(method>=0);
  const sourceId='source-'+asset.id;model.sources.push({id:sourceId,url:asset.sourceURL,sha256:asset.uri.slice(7),retrievedAt:new Date(asset.at).toISOString(),artifact:asset.artifact,scope:'原文在'+asset.method+'下展示的'+(asset.purpose==='syntax'?'参数语法示例':'效果对照')+'，保留原始图片。'});
  const descriptions={ 'method-1-image-1':'在图片 URL 中添加 darksrc=invert；图中提示特别适合黑、白、灰图像。','method-1-image-2':'原图以左右两栏对照未适配夜间模式与反色后的黑白示意图。','method-2-image-1':'普通图片使用 darksrc=xxx.jpg；高清屏可选用 darksrcset=...，用法与 srcset 一致。','method-2-image-2':'原图以三栏对照未适配、替换指定图片和替换多分辨率图片集合的效果。'};
  model.assets.push({id:asset.id,subject:{statement:method===0?'invert-method':'replacement-method'},label:asset.caption,description:descriptions[asset.id],uri:asset.uri,mediaType:asset.mediaType,source:sourceId});
}
for(const [i,link]of oracle.links.filter(a=>a.label.includes('参考手册')||a.label==='VLOOK 简介'||a.label==='轻轻一点去看看').entries())model.actions.push({id:'continue-reference-'+i,subject:{task:'understand-adaptation'},purpose:link.label==='轻轻一点去看看'?'阅读作者的更多专题':link.label,target:link.target,effect:{kind:'handoff',description:'在来源提供的网站继续阅读。'},source});
const resolved=read(path.join(root,'resolved-references.json'));for(const reference of resolved){const original=oracle.links.find(link=>link.target===reference.observedTarget);assert.ok(original);let current=original.target;for(const next of reference.publishedTargetChain.slice(1)){assert.ok(['sspai.com','link.zhihu.com'].includes(new URL(current).hostname));assert.equal(new URL(current).searchParams.get('target'),next);current=next;}assert.equal(new URL(current).hostname,'madmaxchow.github.io');const action=model.actions.find(a=>a.target===original.target);assert.ok(action);action.target=reference.verified?reference.finalURL:current;
  if(reference.verified){assert.equal(hash(fs.readFileSync(path.join(root,reference.artifact))),reference.sha256);const id='official-reference-'+model.sources.length;model.sources.push({id,url:reference.finalURL,sha256:reference.sha256,retrievedAt:reference.at,artifact:reference.artifact,scope:'原文所引用的 VLOOK 官方资料。'});action.source=id;}
}
model.actions.push({id:'read-original-guide',subject:{task:'understand-adaptation'},purpose:'查看原文与平台讨论',target:capture.content.url,effect:{kind:'handoff',description:'在少数派原文继续阅读或参与讨论。'},source},{id:'read-author',subject:{task:'understand-adaptation'},purpose:'了解作者 '+oracle.author.name,target:oracle.author.url,effect:{kind:'handoff',description:'打开原文提供的作者资料。'},source});
const introductoryLinks = new Set(['VLOOK™', 'Typora', 'Markdown', 'MIT License', 'OSCHINA 开源中国']);
const introductionReferences = oracle.links.filter(link => introductoryLinks.has(link.label));
assert.equal(introductionReferences.length, introductoryLinks.size);
for (const [index, link] of introductionReferences.entries()) {
  model.actions.push({
    id:'intro-reference-'+index, subject:{task:'understand-adaptation'},
    purpose:link.label, target:link.target, source,
    effect:{kind:'handoff', description:'打开该术语在原文中提供的参考入口。'},
  });
}
// Supporting resources stay grouped with the article's continuation links.
const references=model.actions;model.actions=[];model.concepts.push({id:'learning-reference',label:'学习参考资料',properties:[property('name','资料'),property('purpose','可继续了解的内容')]});collection('learning-references','继续学习与来源','learning-reference',references.map((reference,i)=>{const id='reference-'+i;model.actions.push({...reference,subject:{collection:'learning-references',record:id}});return {id,label:reference.purpose,values:{name:reference.purpose,purpose:reference.effect.description}};}));edge('references-support-learning','supports','learning-references','understand-adaptation');
model.tasks.push({id:'understand-adaptation',purpose:'理解与选择方法',verb:'understand',subject:'choose-adaptation',fields:[],context:[],requires:[]},{id:'find-image-parameter',purpose:'查询语法参数',verb:'lookup',subject:'image-parameters',fields:['name','example','method','usage'],context:['tool-scope'],requires:[]},{id:'find-method-for-image',purpose:'按我的图像查适配方式',verb:'lookup',subject:'adaptation-methods',fields:['name','imageKind','sourceBasis','figureSuitability'],context:['tool-scope'],requires:[]});
const verdict=validate(model);assert.equal(verdict.ok,true,JSON.stringify(verdict.errors));const outputs={'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'},artifactsDirectory:path.join(benchmark,'artifacts')})};assert.deepEqual(fingerprints(),sources,'Source changed during adaptation');for(const [file,bytes]of Object.entries(outputs))fs.writeFileSync(path.join(root,file),bytes);
const report={status:'partial-prototype',sources,artifacts:Object.fromEntries(Object.entries(outputs).map(([file,bytes])=>[file,hash(bytes)])),sourceDocumentSHA256:document.sha256,implemented:['two learning methods and their actual tool scope','three parameter examples transcribed from inspected source images','four source-owned syntax/result images without new language constructs','source-provided reference, original and author handoffs'],remaining:['actual DOM, resource ownership and learning-task checks','independent completeness audit and cross-device comparison','platform engagement is a handoff, not a reproduced comment or payment service']};fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({ok:true,assets:model.assets.length,parameters:transcriptions.parameters.length,actions:model.actions.length}));
