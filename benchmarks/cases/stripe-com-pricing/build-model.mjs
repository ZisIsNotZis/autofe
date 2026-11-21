// Business adaptation of observed offers and card charges; shared frontend only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inputs=['build-model.mjs','extract-source.py','../../source_dom.py','case.json','source-oracle.json',...['core.mjs','temporal.mjs','ui-text.mjs','projection.mjs','discourse-projection.mjs','resources.mjs','artifacts.mjs','build-reader.mjs','inline-json.mjs','reader-query.mjs','reader-app.mjs','reader.css','lab/style.css'].map(p=>'../../../semantic/'+p)];
const fingerprints=()=>{const c=JSON.parse(fs.readFileSync(path.join(root,'case.json'),'utf8')),m=JSON.parse(fs.readFileSync(path.join(benchmark,c.source.capture),'utf8')),d=m.views.find(v=>v.width===1440).document;return Object.fromEntries([...inputs,path.relative(root,path.join(benchmark,c.source.capture)),path.relative(root,path.join(benchmark,path.dirname(c.source.capture),d.artifact))].map(file=>[file,hash(fs.readFileSync(path.join(root,file)))]));},sources=fingerprints();
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),definition=read(path.join(root,'case.json')),capture=read(path.join(benchmark,definition.source.capture)),oracle=read(path.join(root,'source-oracle.json'));
const document=capture.views.find(v=>v.width===1440).document,sourceBytes=fs.readFileSync(path.join(benchmark,path.dirname(definition.source.capture),document.artifact));assert.equal(hash(sourceBytes),oracle.sourceDocumentSHA256);assert.equal(document.sha256,oracle.sourceDocumentSHA256);assert.equal(oracle.documentLanguage,'zh-US');assert.equal(oracle.url,'https://stripe.com/zh-us/pricing');
const sourceId='observed-us-pricing',model={version:'0.5',id:'payment-pricing',label:'Stripe 定价',description:'比较标准与定制方案，理解银行卡基础费率和附加条件，再选择进一步集成或咨询。',sources:[{id:sourceId,url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:'简体中文、美国地区的公开产品方报价快照；不是发票或独立性能验证。'}],concepts:[],collections:[],statements:[],relations:[],tasks:[],assets:[],actions:[]};
const property=(id,label,type='text',unit)=>({id,label,type,...(unit?{unit}:{})}),statement=(id,label,text)=>model.statements.push({id,label,text,source:sourceId}),edge=(id,type,from,to)=>model.relations.push({id,type,from,to});
const collection=(id,label,concept,records)=>model.collections.push({id,label,concept,records,order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:capture.at,description:'本次美国地区公开页面中的'+label+'。'},source:sourceId});
statement('pricing-choice','选择适合企业的计费方式','标准定价与定制化定价分别提供随用随付方案和按企业需求协商的方案。');
statement('regional-scope','报价适用范围','本次来源为美国地区的简体中文页面，费用以美元标价。报价与条件以该次来源快照为准。');
edge('region-for-choice','qualifies','regional-scope','pricing-choice');edge('region-for-offers','qualifies','regional-scope','pricing-approaches');
model.concepts.push({id:'pricing-approach',label:'计费方案',properties:[property('name','方案'),property('description','适用方式'),property('pricing','定价说明')]});
const approaches=oracle.offers.map((offer,i)=>{
  const id=i===0?'standard':'custom',pricing=offer.rate?offer.rate+'，'+offer.basis:offer.sourceText.slice(offer.copy.length).trim();assert.ok(pricing,'Do not turn consultation pricing into zero or an unknown generic number');
  assert.equal(offer.links.length,1);const action=offer.links[0];model.actions.push({id:'continue-'+id,subject:{collection:'pricing-approaches',record:id},purpose:action.label,target:action.target,effect:{kind:'handoff',description:i===0?'在产品方网站继续注册与集成。':'在产品方网站继续咨询定制方案。'},source:sourceId});
  return {id,label:offer.label,values:{name:offer.label,description:offer.description,pricing}};
});collection('pricing-approaches','计费方案','pricing-approach',approaches);edge('offers-explain-choice','explains','pricing-approaches','pricing-choice');
const payments=oracle.products.find(p=>p.label==='Payments'),cards=payments.features.find(f=>f.label==='银行卡和数字钱包');assert.ok(cards);assert.equal(cards.prices.length,1);const quote=cards.prices[0],match=/^(\d+(?:\.\d+)?)%\s*\+\s*US\$(\d+(?:\.\d+)?)$/.exec(quote.amount);assert.ok(match,'Inspect changed fee expression before interpreting it');
assert.equal(quote.amount,oracle.offers[0].rate);assert.equal(quote.basis,oracle.offers[0].basis);
statement('card-payments',cards.label,cards.description.slice(cards.label.length).trim());edge('cards-explain-pricing','explains','card-payments','pricing-choice');
model.concepts.push({id:'card-base-rate',label:'银行卡基础手续费',properties:[property('basis','计费基数与适用条件'),property('percent','比例费率','number','%'),property('fixed','固定手续费','number','USD'),property('quotation','来源报价')]},{id:'card-surcharge',label:'银行卡附加费',properties:[property('condition','适用条件'),property('percent','附加费率','number','%'),property('effect','计费作用'),
  // #1416: the source states each surcharge's trigger as its own clause ("适用于国际银行卡", "如果需要
  // 货币兑换", "手动输入的银行卡"). Until now those clauses existed only as a text label, so no reader
  // control could ever be about them. Each becomes a boolean named with the source's own wording; its
  // value is computed below by asking whether THAT clause is the one this row's condition states.
  ...quote.additionalCharges.map((fee,i)=>property('applies-'+i,fee.condition,'boolean'))]});
collection('card-base-rates','基础手续费','card-base-rate',[{id:'domestic-successful-card-payment',label:quote.basis,values:{basis:quote.basis,percent:Number(match[1]),fixed:Number(match[2]),quotation:quote.amount}}]);edge('base-rate-explains-cards','explains','card-base-rates','card-payments');
assert.equal(quote.additionalCharges.length,3);collection('card-surcharges','可能加收的费用','card-surcharge',quote.additionalCharges.map((fee,i)=>{const value=/^\+\s*(\d+(?:\.\d+)?)%$/.exec(fee.amount);assert.ok(value,'Do not confuse a cap, minimum or fixed charge with a percentage surcharge');
  // #1416: each row answers yes to exactly the clause its own source condition IS. The test is
  // equality against the source's own wording -- not a keyword table and not "a card that is
  // international means 1.5%": nothing here knows what 国际 means, only which clause it is.
  const clauses=Object.fromEntries(quote.additionalCharges.map((other,j)=>['applies-'+j,other.condition===fee.condition]));
  return {id:'surcharge-'+(i+1),label:fee.condition,values:{condition:fee.condition,percent:Number(value[1]),effect:'在符合条件时另加',...clauses}};}));edge('surcharges-qualify-base','qualifies','card-surcharges','card-base-rates');
model.tasks.push({id:'compare-approaches',purpose:'比较计费方案',verb:'compare',subject:'pricing-approaches',fields:['name','description','pricing'],context:[],requires:[]},{id:'understand-pricing',purpose:'理解方案与手续费',verb:'understand',subject:'pricing-choice',fields:[],context:[],requires:[]});
// #1416: the surcharge collection had no task of its own, so it was only ever evidence under
// understand-pricing and no reader control could be about it. This task makes "which surcharges
// apply to my transaction?" an askable question: the fields are the source's own clauses, verbatim.
model.tasks.push({id:'which-surcharges-apply',purpose:'我的交易会被加收哪些费用',verb:'lookup',subject:'card-surcharges',fields:['condition','percent','effect',...quote.additionalCharges.map((fee,i)=>'applies-'+i)],context:[],requires:[]});
model.concepts.push({id:'priced-product',label:'提供定价的产品',properties:[property('name','产品'),property('description','产品用途')]},{id:'product-fee-quotation',label:'产品收费说明',properties:[{id:'product',label:'产品',type:'reference',collection:'priced-products'},property('pricing','收费与适用条件')]});
const action=(id,owner,link)=>{if(!/^https?:/.test(link.target))return;model.actions.push({id,subject:owner,purpose:link.label||'查看相关说明',target:link.target,effect:{kind:'handoff',description:'在产品方提供的网站继续了解或办理。'},source:sourceId});};
collection('priced-products','产品目录','priced-product',oracle.products.map(product=>{
  for(const [i,link]of product.links.entries())action('product-'+product.id+'-'+i,{collection:'priced-products',record:product.id},link);
  return {id:product.id,label:product.label,values:{name:product.label,description:product.description}};
}));
const fees=oracle.products.flatMap(product=>product.features.map(feature=>{
  const id='fee-'+hash(product.id+'\n'+feature.label).slice(0,20);let pricing=feature.priceText;
  for(const link of feature.links.filter(a=>a.kind==='continuation'))pricing=pricing.replaceAll(link.label,'');pricing=pricing.trim()||feature.priceText;
  const scope=feature.description.startsWith(feature.label)?feature.description.slice(feature.label.length).trim():feature.description;if(scope)pricing=scope+'\n'+pricing;
  if(feature.groupContext&&/包含|费用|费率|标准定价|定制化定价|收费/.test(feature.groupContext))pricing=feature.groupContext+'\n'+pricing;
  for(const [i,link]of feature.links.entries())action('explain-'+id+'-'+i,{collection:'product-fees',record:id},link);
  return {id,label:feature.label,values:{product:product.id,pricing}};
}));assert.equal(new Set(fees.map(f=>f.id)).size,fees.length,'Inspect duplicate source fee identities');collection('product-fees','各产品收费说明','product-fee-quotation',fees);
model.tasks.push({id:'find-product',purpose:'选择产品',verb:'lookup',subject:'priced-products',fields:['name','description'],context:['regional-scope'],requires:[]},{id:'find-product-fees',purpose:'查询产品费用',verb:'lookup',subject:'product-fees',fields:['product','pricing'],context:['regional-scope'],requires:[]});
const verdict=validate(model);assert.equal(verdict.ok,true,JSON.stringify(verdict.errors));const outputs={'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{policy:'reading',appearance:{scheme:'light'}})};assert.deepEqual(fingerprints(),sources,'Inputs changed during adaptation');
for(const [file,bytes]of Object.entries(outputs))fs.writeFileSync(path.join(root,file),bytes);
const report={status:'partial-prototype',sources,artifacts:Object.fromEntries(Object.entries(outputs).map(([file,bytes])=>[file,hash(bytes)])),sourceDocumentSHA256:document.sha256,implemented:['two source-owned pricing approaches and external continuations','typed domestic card percentage and fixed USD charge with billing basis','three distinct conditional percentage surcharges','23 source-identified products with their continuations','67 source-owned fee quotations with product references and applicable group conditions'],remaining:['independent completeness audit of all quotation clauses, inclusions, caps, minimums and consultation terms','source interaction, FAQ and regional variants','the quotation catalog is for interpretation, not a universal fee calculator','experience comparison with the original website']};fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({ok:true,collections:model.collections.length,feeQuotations:fees.length,actions:model.actions.length}));
