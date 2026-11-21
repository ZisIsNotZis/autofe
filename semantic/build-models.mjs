// Rebuild only from frozen source bytes. Never refresh the network implicitly.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {validate} from './core.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex');
const provenance=(name,id,scope)=>{
  const p=read('sources/'+name+'.provenance.json');
  const artifact='sources/'+name+'.json';
  if(hash(artifact)!==p.sha256)throw Error('Source bytes changed: '+name);
  return {id,url:p.url,sha256:p.sha256,retrievedAt:p.retrievedAt,artifact,scope};
};
const base=(id,label,description,sources)=>({version:'0.3',id,label,description,sources,concepts:[],collections:[],statements:[],relations:[],tasks:[]});
const property=(id,label,type='text',extra={})=>({id,label,type,...extra});
const coverage=(kind,asOf,description)=>({kind,asOf,description});
const task=(id,purpose,verb,subject,fields,context=[])=>({id,purpose,verb,subject,fields,context,requires:[]});
const tables=JSON.parse(execFileSync('python',[path.join(root,'extract-ni.py')],{encoding:'utf8'}));
const niSource={id:'gov-ni',url:'https://www.gov.uk/national-insurance-rates-letters',sha256:hash('sources/ni-rates.html'),retrievedAt:'2026-11-12T01:28:39Z',artifact:'sources/ni-rates.html',scope:'官方正文中两张 Class 1 费率表及年度说明；不迁移完整指南，不提供缴费计算。'};
if(niSource.sha256!=='21c28864316ddd778686ad5d6e5385712d85b3bf3bea4110405ba09b8e2511d9')throw Error('NI source differs from reviewed capture');
const ni=base('ni-rates','查清一项费率','按类别与收入区间查找适用比例，区分雇员与雇主的缴费责任，并核对适用年度。',[niSource]);
ni.statements=[{id:'ni-period',text:'From 6 April 2026 to 5 April 2027.',source:'gov-ni'}];
for(const [i,kind] of ['employee','employer'].entries()){
  const fields=['category','lower-band','middle-band','upper-band'];
  const concept=kind+'-contribution';
  ni.concepts.push({id:concept,label:kind==='employee'?'Employee contribution':'Employer contribution',properties:tables[i][0].map((label,j)=>property(fields[j],label))});
  const collection=kind+'-rates';
  ni.collections.push({id:collection,label:kind==='employee'?'Employee National Insurance rates':'Employer National Insurance rates',concept,records:tables[i].slice(1).map(row=>({id:kind+'-'+row[0].toLowerCase(),values:Object.fromEntries(fields.map((f,j)=>[f,row[j]]))})),order:{by:'category',direction:'ascending',meaning:'类别字母顺序，无风险或重要性排序含义。'},coverage:coverage('complete',niSource.retrievedAt,'完整保留本次来源中该费率表的 16 个类别；不代表整份指南已迁移。'),source:'gov-ni'});
  ni.tasks.push(task('compare-'+kind,kind==='employee'?'按类别和收入区间查找雇员费率':'按类别和收入区间查找雇主费率','compare',collection,fields,['ni-period']));
  ni.relations.push({id:'period-'+kind,type:'qualifies',from:'ni-period',to:collection});
}
const holidaySource=provenance('bank-holidays','gov-holidays','官方 bank-holidays JSON：仅 England and Wales、2026 年的 title/date/notes；不据此推断单位停业或个人休假权利。');
const holidays=base('bank-holidays','2026 年英格兰与威尔士法定假日','了解假日的日期、适用地区和补充注记；其他地区的安排不在本次范围内。',[holidaySource]);
holidays.concepts=[{id:'holiday',label:'Bank holiday',properties:[property('name','事件名称'),property('date','日期','date'),property('division','适用地区'),property('notes','来源补充说明')]}];
holidays.collections=[{id:'holiday-events',label:'England and Wales · 2026',concept:'holiday',records:read('sources/bank-holidays.json')['england-and-wales'].events.filter(e=>e.date.startsWith('2026')).map(e=>({id:'holiday-'+e.date,values:{name:e.title,date:e.date,division:'England and Wales',notes:e.notes}})),order:{by:'date',direction:'ascending',meaning:'事件发生日期从早到晚。'},coverage:coverage('complete',holidaySource.retrievedAt,'仅所捕获 England and Wales、2026 年事件，不覆盖其他地区或年份。'),source:'gov-holidays'}];
holidays.statements=[{id:'holiday-scope',text:'Division: england-and-wales. Events dated 2026.',source:'gov-holidays'}];
holidays.relations=[{id:'holiday-jurisdiction',type:'qualifies',from:'holiday-scope',to:'holiday-events'}];
holidays.tasks=[task('understand-holidays','了解事件日期、适用地区与补充说明','understand','holiday-events',['name','date','division','notes'],['holiday-scope'])];
const quakeSource=provenance('earthquakes','usgs-feed','USGS 2.5+ day GeoJSON 的一次冻结响应；保留全部 features 的地点、时间、震级、深度，不是实时预警或灾害判断。');
const feed=read('sources/earthquakes.json');
const quakes=base('earthquake-events','了解地震事件','按发生时刻了解一次来源快照中的地点、震级与深度；这不是实时预警。',[quakeSource]);
quakes.concepts=[{id:'earthquake',label:'USGS earthquake report',properties:[property('place','地点'),property('occurred','发生时间（UTC）','instant'),property('magnitude','震级','number'),property('depth','深度','number',{unit:'km'})]}];
quakes.collections=[{id:'quake-events',label:'USGS · 2.5+ day feed snapshot',concept:'earthquake',records:feed.features.map(e=>({id:'quake-'+e.id.toLowerCase().replace(/[^a-z0-9-]/g,'-'),values:{place:e.properties.place,occurred:new Date(e.properties.time).toISOString(),magnitude:e.properties.mag,depth:e.geometry.coordinates[2]}})),order:{by:'occurred',direction:'descending',meaning:'发生时间由新到旧；不是严重程度或风险排序。'},coverage:coverage('snapshot',new Date(feed.metadata.generated).toISOString(),'冻结响应内的全部事件；来源会持续更新，本实验不轮询。'),source:'usgs-feed'}];
quakes.statements=[{id:'quake-title',text:feed.metadata.title,source:'usgs-feed'}];
quakes.relations=[{id:'quake-scope',type:'qualifies',from:'quake-title',to:'quake-events'}];
quakes.tasks=[task('inspect-quakes','检查事件的时间、地点、震级与深度','inspect','quake-events',['place','occurred','magnitude','depth'],['quake-title'])];
fs.mkdirSync(path.join(root,'models'),{recursive:true});
for(const m of [ni,holidays,quakes]){
  const v=validate(m);if(!v.ok)throw Error(JSON.stringify(v));
  fs.writeFileSync(path.join(root,'models',m.id+'.json'),JSON.stringify(m,null,2)+'\n');
  console.log(m.id+': '+m.collections.reduce((n,c)=>n+c.records.length,0)+' records');
}
