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
const sources = fingerprints(), source = 'stripe-capture';
assert.equal(oracle.guides.length, 29);
assert.equal(oracle.codeFreeCount, 2);

const fields = [
  {id:'label',label:'指南名称',type:'text'},
  {id:'group',label:'主题分组',type:'text'},
  {id:'href',label:'官方地址',type:'text'},
  {id:'codeFree',label:'无需代码',type:'boolean'},
  {id:'description',label:'页面说明',type:'text'},
  {id:'section',label:'一级分区',type:'text'},
  {id:'groupPath',label:'所在分区',type:'text'},
];
// 源页面的分组是「h2 一级分区 → （更多指南内）子组标题」两层；分组标题「支付方式」在卡片区与
// 「更多指南」里各出现一次，只靠 group 一个字段无法区分这两组，所以按 href 反查层级。
const hierarchy = new Map(oracle.groups.flatMap(group => group.guides.map(guide =>
  [guide.href, {section: group.parent ?? group.label, groupPath: group.path}])));
const statements = [
  {id:'overview',label:'付款',text:'Stripe 文档的付款总览页：先按支付选项与支付方式分组介绍可接入的指南，再给出支付之外、平台和市场，以及更多指南的入口。',source},
  {id:'hidden-tabs',label:'只展开了一个标签面板',text:'支付选项标签组共五个标签：最热门、在线、线下、订阅、开账单，冻结页面只展开「最热门」。另外四个面板的内容不在这份冻结页面里。',source},
  {id:'scope-note',label:'页面开头的用例查找不在范围',text:'冻结页面开头的用例查找没有提供可核对的指南条目，本次只覆盖可见的指南区。',source},
  {id:'code-free-note',label:'两条指南标了无需代码',text:'动态支付方式与充值并发送提现这两条指南在原页带「无需代码」徽标，其余指南没有。',source},
];
const model = {
  version:'0.5',id:'stripe-docs-payments',label:oracle.title,description:definition.goal,
  sources:[{id:source,url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:oracle.scope}],
  concepts:[{id:'route',label:'支付集成路线',properties:fields}],
  collections:[{id:'routes',label:'冻结页面上的二十九条指南',concept:'route',source,order:{kind:'unordered'},
    coverage:{kind:'snapshot',asOf:capture.at,description:'取自冻结页面可见指南区：两张支付选项卡片、三个卡片组与五组更多指南。'},
    records:oracle.guides.map(({id,label,group,href,codeFree,description})=>{
      const place = hierarchy.get(href);
      assert.ok(place, '每条指南都应能在源页面的分组层级里找到归属：' + href);
      return {id,label,values:{label,group,href,codeFree,description,...place}};
    }),
  }],
  statements,
  relations:[
    {id:'hidden-tabs-explains-overview',type:'explains',from:'hidden-tabs',to:'overview'},
    {id:'scope-note-explains-overview',type:'explains',from:'scope-note',to:'overview'},
    {id:'code-free-note-supports-routes',type:'supports',from:'code-free-note',to:'overview'},
  ],
  tasks:[
    {id:'understand-payment-options',purpose:'了解页面把支付选项分成哪几类',verb:'understand',subject:'overview',fields:[],context:['hidden-tabs','scope-note'],requires:[]},
    {id:'compare-routes',purpose:'按主题分组并排比较这批集成路线',verb:'compare',subject:'routes',fields:fields.map(f=>f.id),context:['code-free-note'],requires:[]},
    {id:'continue-official',purpose:'从每条指南的原始地址继续到官方文档',verb:'understand',subject:'routes',fields:['label','group','href','codeFree','description'],context:[],requires:[]},
  ],
  assets:[],
  actions:oracle.guides.map(({id,label,href})=>({id:'guide-'+id,purpose:label,target:href,source,
    subject:{collection:'routes',record:id},effect:{kind:'handoff',description:'到 Stripe 官方文档继续这条指南。'},
  })),
};
assert.equal(model.collections[0].records.length,29);
assert.equal(model.actions.length,29);
assert.equal(model.collections[0].records.filter(r=>r.values.codeFree).length,2);
const checked = validate(model);
assert.equal(checked.ok,true,JSON.stringify(checked.errors));
const outputs = {'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'}})};
assert.deepEqual(fingerprints(),sources);
for(const [name,bytes] of Object.entries(outputs)) fs.writeFileSync(path.join(root,name),bytes);
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify({status:'partial-prototype',sources,
  artifacts:Object.fromEntries(Object.entries(outputs).map(([name,bytes])=>[name,hash(bytes)])),
  implemented:['the twenty-nine visible guide entries with their own group, description and official address',
    'the source page hierarchy: five h2 sections, with 更多指南 keeping its five sub-group headings as nine distinguishable group paths',
    'the two same-named 支付方式 headings (card area vs 更多指南) stay separately filterable: three guides vs four',
    'the two entries the source marks as 无需代码','one handoff per guide to its own official address',
    'statements naming the four collapsed tab panels and the out-of-scope use-case finder'],
  remaining:['the four collapsed payment-option tab panels','the use-case finder at the top of the page','the rest of the Stripe documentation site'],
},null,2)+'\n');
console.log(JSON.stringify({routes:model.collections[0].records.length,codeFree:2,handoffs:model.actions.length,}));
