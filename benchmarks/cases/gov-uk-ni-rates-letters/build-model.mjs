// Source adaptation only; every rate row, threshold, group and handoff comes from the frozen capture.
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
assert.equal(oracle.employeeRates.rows.length,16);assert.equal(oracle.employerRates.rows.length,16);assert.equal(oracle.categoryLetters.provenance,'structured-data');
const groups=[...Object.entries(oracle.categoryLetters.groups)].flatMap(([zone,rows])=>rows.map(row=>({...row,zone})));assert.equal(groups.length,16);
const model={version:'0.5',id:'ni-rates-and-letters',label:oracle.title,description:definition.goal,sources:[{id:'official-contribution-rates',url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:oracle.scope}],concepts:[],collections:[],statements:[],relations:[],tasks:[],assets:[],actions:[]},source='official-contribution-rates';
const statement=(id,label,text)=>model.statements.push({id,label,text,source});
const property=(id,label,type='text',extra={})=>({id,label,type,...extra});
const handoff=(id,owner,link,description)=>{if(!/^https?:/.test(link.target))return;model.actions.push({id,subject:owner,purpose:link.label,target:link.target,effect:{kind:'handoff',description},source});};

const basis='£ 每周（括号内为每月）';
const describeThresholds=table=>table.thresholds.map((t,i)=>'第 '+(i+1)+' 档：'+t.weekly+'（月 '+t.monthly+'）').join('；');
statement('tax-year','税年、周期与货币',oracle.taxYear.statement+'。表中的费率按周列出，括号内为对应月额；金额一律为英镑（£）。以下数字只适用于这个税年，其他税年见页面列出的往年费率入口。');
statement('employee-table','雇员缴费率表',oracle.employeeRates.heading+'：'+oracle.employeeRates.intro+'\n档位：'+describeThresholds(oracle.employeeRates)+'\n三列依次是：首档、主档上限以内、超出上限的部分。表中 N/A 表示该档对这个类别不适用，不是 0%。');
statement('employer-table','雇主缴费率表',oracle.employerRates.heading+'：'+oracle.employerRates.intro+'\n档位：'+describeThresholds(oracle.employerRates)+'\n雇主表的第一档从 '+oracle.employerRates.thresholds[0].weekly.replace(/ to .*/,'')+' 起，和雇员表的 '+oracle.employeeRates.thresholds[0].weekly.replace(/ to .*/,'')+' 不同：两张表的门槛不能互相套用。');
statement('threshold-difference','雇员与雇主的门槛不同','雇员表第一档是 '+oracle.employeeRates.thresholds[0].weekly+'（月 '+oracle.employeeRates.thresholds[0].monthly+'），雇主表第一档是 '+oracle.employerRates.thresholds[0].weekly+'（月 '+oracle.employerRates.thresholds[0].monthly+'）。超过第一个上限之后，两张表的档位都按 £967 一周（£4,189 一个月）划分。查费率前先确认自己在查雇员还是雇主，再看类别字母。');
statement('example','例：类别 A、每周 £1,000',oracle.example.paragraphs.join('\n\n')+'\n'+oracle.example.items.map(item=>'· '+item).join('\n')+'\n合计：£1,000 − 0 − 58 − 0.66 = '+oracle.example.total+'（8% 的 £58 来自 £242.01–£967 之间共 £724.99；2% 的 £0.66 来自超过 £967 的 £33）。');
statement('class-1a-1b',oracle.class1aAnd1b.heading,oracle.class1aAnd1b.paragraphs.join('\n\n'));
statement('category-provenance','类别说明只来自页面结构化数据',oracle.categoryLetters.note+'\n这些分组说明、X 与海员说明只出现在页面随附的结构化数据（FAQPage 的 answer）里，正文只有「'+oracle.handoffs.next.label+'」这个跳转；因此这里的类别含义是冻结快照范围内可读到的官方措辞，不表示网页正文里有一张可见的类别表。');
statement('category-general','一般类别字母（A B C H J M V Z）',oracle.categoryLetters.groups.general.map(row=>row.letter+'：'+row.group).join('\n'));
statement('category-freeport','Freeport 特殊税收区（F I L S）',oracle.categoryLetters.zoneIntros.freeport.join('\n')+'\n'+oracle.categoryLetters.groups.freeport.map(row=>row.letter+'：'+row.group).join('\n'));
statement('category-investment-zone','Investment Zone 特殊税收区（N E D K）',oracle.categoryLetters.zoneIntros['investment-zone'].join('\n')+'\n'+oracle.categoryLetters.groups['investment-zone'].map(row=>row.letter+'：'+row.group).join('\n'));
statement('category-x','类别 X',oracle.categoryLetters.x.text+'\nX 不在雇员或雇主的费率表里，遇到 X 不要回到费率表里找百分比。');
statement('category-mariners','海员与远洋渔民',oracle.categoryLetters.mariners.text);
statement('handoff-note','离开本页的官方入口','本页末尾的「'+oracle.handoffs.next.label+'」是下一节的官方入口；「'+oracle.handoffs.print.label+'」打开整个指南的打印版。历史上多年的雇主费率见页面列出的 '+oracle.employerRates.hmrcYears.map(y=>y.label).join('、')+' 入口。');

statement('employee-rate-guide','按类别字母查雇员费率',oracle.taxYear.statement+'。选类别字母，再按各列的收入档查费率。');
statement('employer-rate-guide','按类别字母查雇主费率',oracle.taxYear.statement+'。选类别字母，再按各列的收入档查费率。');

const relations=[
  ['employee-source-explains-guide','explains','employee-table','employee-rate-guide'],
  ['employer-source-explains-guide','explains','employer-table','employer-rate-guide'],
  ['tax-year-qualifies-employee','qualifies','tax-year','employee-table'],
  ['tax-year-qualifies-employer','qualifies','tax-year','employer-table'],
  ['thresholds-explain-employee','explains','threshold-difference','employee-table'],
  ['thresholds-explain-employer','explains','threshold-difference','employer-table'],
  ['example-explains-employee','explains','example','employee-table'],
  ['provenance-qualifies-general','qualifies','category-provenance','category-general'],
  ['provenance-qualifies-freeport','qualifies','category-provenance','category-freeport'],
  ['provenance-qualifies-zone','qualifies','category-provenance','category-investment-zone'],
  ['provenance-qualifies-x','qualifies','category-provenance','category-x'],
  ['handoff-explains-provenance','explains','handoff-note','category-provenance'],
  ['grouped-letters-explain-category','explains','category-groups','category-provenance'],
];
for(const [id,type,from,to]of relations)model.relations.push({id,type,from,to});

const rateFields=table=>[
  property('payer','缴费主体'),property('letter','类别字母'),
  property('upToPrimary',table.thresholds[0].label),
  property('primaryToUpper',table.thresholds[1].label),
  property('aboveUpper',table.thresholds[2].label),
  property('basis','收入单位与周期'),
];
model.concepts.push({id:'employee-rate-row',label:'雇员的类别费率行',properties:rateFields(oracle.employeeRates)},{id:'employer-rate-row',label:'雇主的类别费率行',properties:rateFields(oracle.employerRates)});
const rates=(table,payer)=>({payer,letter:table.letter,upToPrimary:table.values[0],primaryToUpper:table.values[1],aboveUpper:table.values[2],basis});
const employeeRecords=oracle.employeeRates.rows.map(row=>({id:'employee-'+row.letter.toLowerCase(),label:row.letter,values:rates(row,'雇员')}));
const employerRecords=oracle.employerRates.rows.map(row=>({id:'employer-'+row.letter.toLowerCase(),label:row.letter,values:rates(row,'雇主')}));
const order={by:'letter',direction:'ascending',meaning:'按来源表格自上而下的类别字母顺序列出。'};
model.collections.push({id:'employee-rates',label:'雇员缴费率（16 个类别）',concept:'employee-rate-row',records:employeeRecords,source,order,coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获雇员表的全部 16 个类别行与三档费率，N/A 原样保留为不适用。'}},{id:'employer-rates',label:'雇主缴费率（16 个类别）',concept:'employer-rate-row',records:employerRecords,source,order,coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获雇主表的全部 16 个类别行与三档费率；雇主门槛与雇员门槛不同。'}});

// #1773: the three COLUMNS are bands, and a band is a business quantity, not a heading. Each table
// cell therefore becomes one fact: (payer, letter, band, rate). The band spans are PARSED from the
// frozen column headings and then asserted back against them, so no threshold can be typed in here.
const weeklySpan=head=>{
  const money=s=>Number(s.replace(/[£,\s]/g,''));
  const two=head.match(/^£([\d,.]+) to £([\d,.]+)$/),open=head.match(/^Over £([\d,.]+)/);
  if(two)return {from:money(two[1]),to:money(two[2])};
  // "Over £967 a week": the figure is stated as NOT included. Spelling it {from:967,open:true} would
  // put £967 in this band as well as the one whose upper end is £967 (measured, see accept-weekly-band).
  if(open)return {above:money(open[1])};
  throw Error('Unparsed band heading: '+head);
};
const bandSpans=table=>table.thresholds.map(t=>{const span=weeklySpan(t.weekly);
  const back='above'in span?`Over £${span.above} a week`:`£${span.from} to £${span.to}`;
  assert.equal(back,t.weekly,'band heading did not round-trip: '+t.weekly);
  return span;});
const bandFields=[property('payer','缴费主体'),property('letter','类别字母'),property('band','周薪所在档','span',{unit:'£ 每周'}),property('bandLabel','来源里的档位标题'),property('rate','该档费率'),property('basis','收入单位与周期')];
model.concepts.push({id:'rate-band-cell',label:'类别字母 × 收入档的一格',properties:bandFields});
const bandRecords=(table,payer,name)=>bandSpans(table).flatMap((span,index)=>table.rows.map(row=>({
  id:payer+'-'+row.letter.toLowerCase()+'-'+(index+1),label:name+' '+row.letter+' 第 '+(index+1)+' 档',
  values:{payer:name,letter:row.letter,band:span,bandLabel:table.thresholds[index].label,rate:row.values[index],basis},
})));
const bandCells=[...bandRecords(oracle.employeeRates,'employee','雇员'),...bandRecords(oracle.employerRates,'employer','雇主')];
// N/A is the source's own word for "this band does not apply to this letter". It is kept verbatim and
// is never turned into 0%: 96 cells, three letters of which state it in all three bands.
assert.equal(bandCells.length,96);
assert.deepEqual([...new Set(bandCells.filter(c=>c.values.rate==='N/A').map(c=>c.values.letter))].sort(),['C','K','S']);
model.collections.push({id:'rate-bands',label:'收入档 × 类别字母的费率格（雇员与雇主各 48 格）',concept:'rate-band-cell',records:bandCells,source,
  order:{by:'band',direction:'ascending',meaning:'按收入档从低到高排列；同一档内按来源表格的类别字母顺序。'},
  coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获两张表的三条列标题与全部 16 行费率，逐格展开为 96 条；N/A 原样保留。'}});
statement('band-meaning','收入档的含义与两端','来源把收入分成三档：'+oracle.employeeRates.thresholds.map(t=>t.weekly).join('；')+'。前两档写成「从 A 到 B」，两端都含在内；第三档写成「超过 967 一周」，£967 本身属于第二档，不属于第三档。雇主表的第一档从 '+oracle.employerRates.thresholds[0].weekly+' 起，与雇员表不同。费率格里的 N/A 是来源原话，意思是这一档对该类别字母不适用，不是 0%。');
model.relations.push({id:'band-meaning-explains-cells',type:'explains',from:'band-meaning',to:'rate-bands'});
// The purpose is also the button's label (semantic/workflow/reading-client.mjs:31), and the nav wraps
// at 390: the long sentence added a fourth row, 176px against 130px, and pushed the first value of
// three tasks to 1023–1092px. Measured against the signed 977px (see the report); the short label
// keeps five tasks in three rows and the reading at 977px.
model.tasks.push({id:'which-band-applies',purpose:'周薪落在哪一档',verb:'lookup',subject:'rate-bands',fields:['payer','letter','band','bandLabel','rate'],context:['tax-year','band-meaning'],requires:[]});

model.concepts.push({id:'ni-category',label:'NI 类别字母',properties:[property('letter','类别字母'),property('zone','所属分区'),property('group','官方说明')]});
const zoneLabel={general:'一般类别',freeport:'Freeport 特殊税收区',
  'investment-zone':'Investment Zone 特殊税收区'};
const categoryRecords=groups.map(row=>({id:'category-'+row.letter.toLowerCase(),label:row.letter,values:{letter:row.letter,zone:zoneLabel[row.zone],group:row.group}}));
model.collections.push({id:'category-groups',label:'类别字母与官方说明（16 条，来自结构化数据）',concept:'ni-category',records:categoryRecords,source,
  order:{by:'letter',direction:'ascending',meaning:'按类别字母顺序列出；分区（一般／Freeport／Investment Zone）写在每条记录里。'},
  coverage:{kind:'snapshot',asOf:capture.at,description:'冻结捕获结构化数据中的三个分区共 16 条类别说明；X 与海员说明不是表格行，另见 X 与海员两条说明。'}});
for(const row of groups){
  const recordId='category-'+row.letter.toLowerCase();
  for(const [index,link]of row.links.entries())handoff('category-link-'+row.letter.toLowerCase()+'-'+index,{collection:'category-groups',record:recordId},link,'到官方页面继续读这个类别字母的适用条件；本页只保留冻结快照的措辞。');
}

const rateSources=[
  ['employee-table',oracle.employeeRates.links],
  ['employer-table',[...oracle.employerRates.links,...oracle.employerRates.hmrcYears]],
];
let rateLinkIndex=0;
for(const [statement,links] of rateSources){
  for(const link of links)handoff('rate-link-'+rateLinkIndex++,{statement},link,'前往官方页面核对历史费率、计算器或表格。');
}
for(const [index,link]of oracle.class1aAnd1b.links.filter(link=>link.label==='expenses and benefits'||link.label==='redundancy payments').entries())handoff('class-link-'+index,{statement:'class-1a-1b'},link,'到官方页面继续读 Class 1A 与 1B 的适用范围；本页不判断某笔支付属于哪一类。');
handoff('handoff-next',{statement:'handoff-note'},oracle.handoffs.next,'到官方指南的下一节继续读类别字母的完整说明。');
handoff('handoff-print',{statement:'handoff-note'},oracle.handoffs.print,'打开整个指南的官方打印版；本页只保留冻结快照中的这一页。');
for(const [index,link]of oracle.categoryLetters.mariners.links.filter(link=>link.target.includes('ca42')||link.label==='how much').entries())handoff('mariners-link-'+index,{statement:'category-mariners'},link,'到官方页面继续读海员与远洋渔民的 NI 规则；本页不判断某人是否适用 CA42。');


const rateTask=(id,purpose,collection,table,guide)=>model.tasks.push({
  id,purpose,verb:'lookup',subject:collection,fields:rateFields(table).map(f=>f.id),
  context:[guide],requires:[],
});
rateTask('employee-rate','查雇员缴费率','employee-rates',oracle.employeeRates,'employee-rate-guide');
rateTask('employer-rate','查雇主缴费率','employer-rates',oracle.employerRates,'employer-rate-guide');
model.tasks.push({id:'check-category-letter',purpose:'读懂类别字母的含义与来源范围',verb:'understand',subject:'category-provenance',fields:[],context:['category-general','category-freeport','category-investment-zone','category-x','category-mariners'],requires:[]},{id:'read-other-contributions',purpose:'单独读 Class 1A 与 Class 1B 的适用对象',verb:'understand',subject:'class-1a-1b',fields:[],context:['tax-year'],requires:[]});

const result=validate(model);assert.equal(result.ok,true,JSON.stringify(result.errors));const outputs={'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'}})};assert.deepEqual(fingerprints(),sources);for(const [file,bytes]of Object.entries(outputs))fs.writeFileSync(path.join(root,file),bytes);
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify({status:'partial-prototype',sources,artifacts:Object.fromEntries(Object.entries(outputs).map(([file,bytes])=>[file,hash(bytes)])),implemented:['both 16-row rate tables with their own thresholds, N/A kept as not applicable and the weekly/monthly basis in every row','the worked example for category A at £1,000 a week, kept as the source words plus the £58.66 total','all 16 category-letter explanations in their three zones, plus X and the mariners note, marked as coming only from the page structured data','Class 1A and 1B kept apart from the wage-column rates','official handoffs: next section, printable guide, HMRC earlier tax years, payroll calculators and the category-letter links'],remaining:['compare the rendered task paths with the source page experience and check handoff visibility beyond the first screen','validate with a real employee or employer whether they find their own category letter and rate without help']},null,2)+'\n');console.log(JSON.stringify({ok:true,employeeRows:employeeRecords.length,employerRows:employerRecords.length,categoryRows:categoryRecords.length,actions:model.actions.length,relations:model.relations.length,}));
