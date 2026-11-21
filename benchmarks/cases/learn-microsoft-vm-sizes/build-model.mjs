// Source adaptation only; every family, series and handoff comes from the frozen capture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..'),read=file=>JSON.parse(fs.readFileSync(file,'utf8')),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),rel=file=>path.relative(root,file).split(path.sep).join('/');
const definition=read(path.join(root,'case.json')),capture=read(path.join(benchmark,definition.source.capture)),oracle=read(path.join(root,'source-oracle.json')),document=capture.views.find(v=>v.width===1440).document;
const inputs=['build-model.mjs','extract-source.py','../../source_dom.py','case.json','source-oracle.json',rel(path.join(benchmark,definition.source.capture)),rel(path.join(benchmark,path.dirname(definition.source.capture),document.artifact)),...['core.mjs','temporal.mjs','ui-text.mjs','projection.mjs','discourse-projection.mjs','resources.mjs','artifacts.mjs','build-reader.mjs','inline-json.mjs','reader-query.mjs','reader-app.mjs','reader.css','lab/style.css'].map(p=>'../../../semantic/'+p)];
const fingerprints=()=>Object.fromEntries(inputs.map(file=>[file,hash(fs.readFileSync(path.join(root,file)))])),sources=fingerprints();assert.equal(document.sha256,oracle.sourceDocumentSHA256);
assert.equal(oracle.types.length,7);assert.equal(oracle.types.flatMap(t=>t.families).length,20);
const model={version:'0.5',id:'choose-azure-vm-size',label:oracle.title,description:definition.goal,sources:[{id:'official-overview',url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:oracle.scope}],concepts:[],collections:[],statements:[],relations:[],tasks:[],assets:[],actions:[]},source='official-overview';
const statement=(id,label,text)=>model.statements.push({id,label,text,source});
const slug=value=>value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),property=(id,label,type='text',extra={})=>({id,label,type,...extra});
// Type, Series and Size are three separate levels of the source's own step table.
const naming=[oracle.breakdown.tabpanel_1_breakdownseries,oracle.breakdown.tabpanel_1_breakdownsize];
statement('naming-rules','读懂 Azure VM 名称','系列名标出一组硬件特性相近的 VM，例如 DCads_v5-series。具体规格名还带有配置信息，例如 Standard_DC8ads_v5。看下面两个例子，按出现的字母和数字去查。');
statement('naming-series-example','Series 示例 · DCads_v5-series',naming[0].paragraphs.join(' '));
statement('naming-size-example','Size 示例 · Standard_DC8ads_v5',naming[1].paragraphs.join(' '));
statement('naming-optional-parts','有些标记会省略',naming[0].note);
statement('steps','Type、Series、Size 三步区分',oracle.steps.map(s=>s.step+'：'+s.description).join('\n\n'));
statement('relationship','Type、Series 与 Size 不是同一回事','Type 是按预期工作负载做的粗分类（'+oracle.steps[0].step+'：'+oracle.steps[0].description+'）。Series 是硬件与特性相近的一组规模（'+oracle.steps[1].step+'：'+oracle.steps[1].description+'）。Size 是包含 vCPU、内存与加速器的具体配置（'+oracle.steps[2].step+'：'+oracle.steps[2].description+'）。family 与 series 都位于某个 Type 之下，既不是 Type 的替代品，也不等于 Size。');
statement('family-lookup-guide','按工作负载选 family','已知 Type 时按「所属 Type」筛选，也可以直接搜索工作负载。');
statement('series-lookup-guide','找到 family 下的系列','按 family 筛选即可缩小范围。「退役入口」跳转到生命周期清单。');
for(const type of oracle.types)statement(type.id,type.heading,type.intro.join('\n'));
const placements=[];for(const type of oracle.types)for(const family of type.families){
  if(family.target===null)placements.push(type.heading+' 下的 '+family.label+' 在来源中没有可打开的 family 链接，只是承载「'+family.workloads.join('；')+'」这些规模的纯文本条目，不能当作可点开的 family。');
  for(const series of family.series){if(series.retiring)placements.push(type.heading+' ／ '+family.label+' 中的 '+series.label+' 指向退役规模清单，是退役入口，不是当前可选 series；它仍属于 '+family.label+'。');}
}
const dc=oracle.types.find(t=>t.id==='general-purpose').families.find(f=>f.label==='DC-family');assert.ok(dc);placements.push('DC-family 与 A、B、D-family 一样列在 '+oracle.types.find(t=>t.id==='general-purpose').heading+' 之下（工作负载：'+dc.workloads.join('；')+'），不是独立 Type。');
const ebs=oracle.breakdown.tabpanel_1_breakdownseries.footnotes[1].text;placements.push('子 family 与父 family 的关系：'+ebs);
placements.push('HC-family 的 series 标签自带「'+oracle.types.flatMap(t=>t.families).find(f=>f.label==='HC-family').series[0].label+'」，这是来源标签原文，不表示该条已被标记为退役入口。');
statement('family-placement','family 的归属、纯文本条目与退役入口',placements.join('\n'));
for(const type of oracle.types)model.relations.push({id:type.id+'-explains-relationship',type:'explains',from:type.id,to:'relationship'});
model.relations.push(
  {id:'steps-explain-relationship',type:'explains',from:'steps',to:'relationship'},
  {id:'placement-explains-retirement',type:'explains',from:'family-placement',to:'series-lookup-guide'},
  {id:'relationship-guides-naming',type:'explains',from:'relationship',to:'naming-rules'},
  {id:'series-example-explains-naming',type:'explains',from:'naming-series-example',to:'naming-rules'},
  {id:'size-example-explains-naming',type:'explains',from:'naming-size-example',to:'naming-rules'},
  {id:'optional-parts-explain-naming',type:'explains',from:'naming-optional-parts',to:'naming-rules'},
);
const familyFields=[property('name','family'),property('type','所属 Type'),property('workloads','工作负载'),property('series','系列')],seriesFields=[property('name','series'),property('type','所属 Type'),property('family','所属 family'),property('status','生命周期')];
model.concepts.push({id:'vm-family',label:'Type 下的 family',properties:familyFields},{id:'vm-series-entry',label:'family 下的 series',properties:seriesFields});
const order={kind:'unordered'},families=[],series=[];
for(const type of oracle.types)for(const family of type.families){const id=slug(type.id+'-'+family.label);families.push({id,label:family.label,values:{name:family.label,type:type.heading,workloads:family.workloads.join('；'),series:family.series.map(s=>s.label).join('；')}});
  for(const [index,entry]of family.series.entries())series.push({id:id+'-'+index,label:entry.label,values:{name:entry.label,type:type.heading,family:family.label,status:entry.retiring?'退役入口（End of Life）':'当前列出的 series'}});
  if(family.target!==null)model.actions.push({id:'family-'+id,subject:{collection:'vm-families',record:id},purpose:'打开来源中的 '+family.label+' 页面',target:family.target,effect:{kind:'handoff',description:'到来源页面继续查看 '+family.label+' 的规模表；此处不创建或部署任何虚拟机。'},source});
  for(const [index,entry]of family.series.entries())model.actions.push({id:'series-'+id+'-'+index,subject:{collection:'vm-series',record:id+'-'+index},purpose:entry.retiring?'查看退役规模清单':'打开来源中的 '+entry.label+' 页面',target:entry.target,effect:{kind:'handoff',description:entry.retiring?'这是退役入口，到生命周期清单查看这些规模的状态；本页不把它当作当前可选 series。':'到来源页面继续查看 '+entry.label+' 的具体 Size；此处不创建或部署任何虚拟机。'},source});
}
model.collections.push({id:'vm-families',label:'七个 Type 下的 20 个 family',concept:'vm-family',records:families,source,order,coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获中的七个 Type 与其下的全部 family 及工作负载，不补写区域可用性或未列出的 family。'}},{id:'vm-series',label:'各 family 下列出的 series',concept:'vm-series-entry',records:series,source,order,coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获中各 family 列出的全部 series；标为退役入口的条目指向生命周期清单，不是当前可选 series。'}});
const namingFields=[property('part','名称中的部分'),property('explanation','含义'),property('position','来源顺序','number')];
model.concepts.push({id:'vm-name-part',label:'VM 命名规则',properties:namingFields});
const namingSections=[
  {id:'naming-series-rules',example:'naming-series-example',label:'Series 命名规则',parts:['Family','Subfamily','CPU 厂商','附加特性','版本号']},
  {id:'naming-size-rules',example:'naming-size-example',label:'Size 命名规则',parts:['Family','Subfamily','CPU 厂商','附加特性','分隔符','版本号']},
];
for(const [index,section] of namingSections.entries()){
  const records=naming[index].footnotes.map((note,offset)=>({
    id:section.id+'-'+note.marker,label:section.parts[offset],
    values:{part:section.parts[offset],explanation:note.text,position:Number(note.marker)},
  }));
  model.collections.push({id:section.id,label:section.label,concept:'vm-name-part',records,source,
    order:{by:'position',direction:'ascending',meaning:'按来源的脚注顺序列出各部分。'},
    coverage:{kind:'snapshot',asOf:capture.at,description:'来源命名示例的全部编号说明。'},
  });
  model.relations.push({id:section.id+'-explains-example',type:'explains',from:section.id,to:section.example});
}
for(const [index,link]of oracle.steps[0].links.entries())model.actions.push({id:'type-link-'+index,subject:{statement:'steps'},purpose:'查看 '+link.label+' 的 family 表',target:link.target,effect:{kind:'handoff',description:'到来源概览页的 '+link.label+' 分区继续查看；此处不创建或部署任何虚拟机。'},source});
for(const link of oracle.breakdown.tabpanel_1_breakdownseries.links)model.actions.push({id:'naming-link',subject:{statement:'naming-rules'},purpose:link.label,target:link.target,effect:{kind:'handoff',description:'到来源的命名约定页面继续阅读；本页保留冻结快照的脚注原文。'},source});
model.tasks.push({id:'choose-family',purpose:'按工作负载在 Type 下找到 family',verb:'lookup',subject:'vm-families',fields:familyFields.map(f=>f.id),context:['family-lookup-guide'],requires:[]},{id:'read-series-name',purpose:'读懂 series 名字的分段含义',verb:'understand',subject:'naming-rules',fields:[],context:['relationship'],requires:[]},{id:'list-series',purpose:'确认某 family 下的 series 与退役状态',verb:'lookup',subject:'vm-series',fields:seriesFields.map(f=>f.id),context:['series-lookup-guide'],requires:[]});
const result=validate(model);assert.equal(result.ok,true,JSON.stringify(result.errors));const outputs={'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'}})};assert.deepEqual(fingerprints(),sources);for(const [file,bytes]of Object.entries(outputs))fs.writeFileSync(path.join(root,file),bytes);
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify({status:'partial-prototype',sources,artifacts:Object.fromEntries(Object.entries(outputs).map(([file,bytes])=>[file,hash(bytes)])),implemented:['seven source Types with all 20 families, their workloads and every listed series','Type/Series/Size kept as three separate levels; DC-family stays inside General purpose','Other families kept as plain text with no family handoff; End of Life entries kept as retirement handoffs','separate Series and Size rule sets with 5 and 6 attributed footnotes, the shared Note and the naming-conventions link'],remaining:['compare the complete generated task paths with the source experience and inspect handoff visibility beyond the first screen','validate whether people can choose the intended VM family and read the name without assistance']},null,2)+'\n');console.log(JSON.stringify({ok:true,types:oracle.types.length,families:families.length,series:series.length,actions:model.actions.length,}));
