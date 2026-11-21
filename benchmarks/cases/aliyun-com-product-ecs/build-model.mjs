import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validate} from '../../../semantic/core.mjs';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const benchmark = path.resolve(root, '../..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root,file).split(path.sep).join('/');
const definition = read(path.join(root, 'case.json'));
const captureFile = path.join(benchmark, definition.source.capture);
const capture = read(captureFile);
const document = capture.views.find(v => v.width === 1440).document;
const oracle = read(path.join(root, 'source-oracle.json'));
assert.equal(document.sha256, oracle.sourceDocumentSHA256);
const inputPaths = ['build-model.mjs','extract-source.py','../../source_dom.py','case.json','source-oracle.json',
  relative(captureFile), relative(path.join(path.dirname(captureFile),document.artifact)),
  ...['core.mjs','temporal.mjs','ui-text.mjs','projection.mjs','discourse-projection.mjs','resources.mjs','artifacts.mjs','build-reader.mjs',
    'inline-json.mjs','reader-query.mjs','reader-app.mjs','reader.css','lab/style.css'].map(f=>'../../../semantic/'+f)];
const fingerprints = () => Object.fromEntries(inputPaths.map(p => [p,hash(fs.readFileSync(path.join(root,p)))]));
const sources = fingerprints(), source = 'ecs-capture';
const fields = [
  {id:'offer',label:'页面上的推荐实例',type:'text'},
  {id:'cores',label:'核数',type:'number',unit:'核'},
  {id:'memory',label:'内存',type:'number',unit:'G'},
  {id:'term',label:'卡片购买周期',type:'text'},
  {id:'quantity',label:'卡片数量',type:'number'},
];
const statements = [
  {id:'overview',label:'云服务器 ECS',text:'为应用和业务提供按需云端算力。原页分别说明单实例与跨可用区的可用性范围。',source},
  {id:'compare-guide',label:'按实际需要比较',text:'先筛核数和内存，再核对购买周期。同样的规格可能标着不同的周期。',source},
  {id:'official-entry',label:'继续选型或试用',text:'这些是原页提供的通用入口。推荐卡片的「立即购买」按钮没有在冻结页面中提供可核对的目标地址。',source},
  ...Object.entries(oracle.benefits).map(([label,text],i)=>({id:'benefit-'+i,label,text,source})),
];
const model = {
  version:'0.5',id:'aliyun-ecs-selection',label:oracle.title,description:definition.goal,
  sources:[{id:source,url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:oracle.scope}],
  concepts:[{id:'ecs-offer',label:'ECS 推荐实例',properties:fields}],
  collections:[{id:'ecs-offers',label:'六个推荐实例',concept:'ecs-offer',source,order:{kind:'unordered'},
    coverage:{kind:'snapshot',asOf:capture.at,description:'取自冻结页面的六张推荐卡片。G 沿用其内存单位。'},
    records:oracle.cards.map(({id,label,cores,memory,term,quantity})=>({id,label,values:{offer:label,cores,memory,term,quantity}})),
  }],
  statements,
  relations:[
    ...statements.filter(s=>s.id.startsWith('benefit-')).map(s=>({id:s.id+'-supports-overview',type:'supports',from:s.id,to:'overview'})),
    {id:'official-entry-explains-next-step',type:'explains',from:'official-entry',to:'compare-guide'},
  ],
  tasks:[
    {id:'understand-ecs',purpose:'了解 ECS 的用途和可用性',verb:'understand',subject:'overview',fields:[],context:[],requires:[]},
    {id:'compare-instances',purpose:'比较实例规格和购买周期',verb:'compare',subject:'ecs-offers',fields:fields.map(f=>f.id),context:['compare-guide'],requires:[]},
    {id:'continue-official',purpose:'打开官方选型或试用入口',verb:'understand',subject:'official-entry',fields:[],context:[],requires:[]},
  ],
  assets:[],
  actions:Object.entries(oracle.handoffs).map(([purpose,target],i)=>({id:'official-handoff-'+i,purpose,target,source,
    subject:{statement:'official-entry'},effect:{kind:'handoff',description:'到阿里云原站继续此操作。'},
  })),
};
assert.equal(oracle.cards.length,6);
assert.ok(oracle.cards.every(card=>card.purchaseTarget===null));
const checked = validate(model);
assert.equal(checked.ok,true,JSON.stringify(checked.errors));
const outputs = {'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'}})};
assert.deepEqual(fingerprints(),sources);
for(const [name,bytes] of Object.entries(outputs)) fs.writeFileSync(path.join(root,name),bytes);
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify({status:'partial-prototype',sources,
  artifacts:Object.fromEntries(Object.entries(outputs).map(([name,bytes])=>[name,hash(bytes)])),
  implemented:['six original instance specifications, their own terms and quantity','source availability and benefit statements','three observed generic handoffs'],
  remaining:['case-specific button targets, full source experience and the rest of the ECS product page'],
},null,2)+'\n');
console.log(JSON.stringify({offers:model.collections[0].records.length,handoffs:model.actions.length,}));
