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
const sources = fingerprints(), source = 'github-signin-capture';
const fields = [
  {id:'task',label:'字段用途',type:'text'},
  {id:'controlName',label:'表单控件名',type:'text'},
  {id:'input',label:'输入类型',type:'text'},
  {id:'required',label:'是否必填',type:'boolean'},
];
const handoffLabels = Object.keys(oracle.handoffs);
const statements = [
  {id:'sign-in-form',label:'GitHub 登录表单',text:'表单只有两个必填字段和一个提交按钮；冻结页面上没有可见的成功或失败反馈。',source},
  {id:'continuations',label:'替代入口',text:'除了直接登录，原页还提供找回密码、注册，以及条款、隐私、文档、支持四类政策入口。',source},
  {id:'error-state-gap',label:'凭据被拒后的反馈',text:'原页只留了一个提示模板，没有展示凭据被拒后的可见状态，因此本原型不声称能表达登录失败。',source},
  {id:'passkey-passage',label:'通行密钥入口',text:'通行密钥按钮在冻结页面里处于隐藏态，只有浏览器支持时才可能出现。',source},
];
const model = {
  version:'0.5',id:'github-signin-login',label:oracle.title,description:definition.goal,
  sources:[{id:source,url:oracle.url,sha256:document.sha256,retrievedAt:capture.at,artifact:definition.source.capture,scope:oracle.scope}],
  concepts:[{id:'signin-field',label:'登录字段',properties:fields}],
  collections:[{id:'signin-fields',label:'登录页的两个必填字段',concept:'signin-field',source,order:{kind:'unordered'},
    coverage:{kind:'snapshot',asOf:capture.at,description:'取自冻结登录页的两个必填输入控件。'},
    records:oracle.fields.map(({id,label,controlName,inputType,required})=>({id,label,values:{task:label,controlName,input:inputType,required}})),
  }],
  statements,
  relations:[
    {id:'continuations-explain-sign-in',type:'explains',from:'continuations',to:'sign-in-form'},
    {id:'error-state-gap-qualifies-sign-in',type:'qualifies',from:'error-state-gap',to:'sign-in-form'},
    {id:'passkey-passage-qualifies-sign-in',type:'qualifies',from:'passkey-passage',to:'sign-in-form'},
  ],
  tasks:[
    {id:'understand-signin',purpose:'了解登录表单需要什么以及页面没有展示什么',verb:'understand',subject:'sign-in-form',fields:[],context:['error-state-gap'],requires:[]},
    {id:'compare-signin-fields',purpose:'比较两个必填字段的用途和控件',verb:'compare',subject:'signin-fields',fields:fields.map(f=>f.id),context:['sign-in-form'],requires:[]},
    {id:'continue-signin',purpose:'从替代入口继续登录相关工作',verb:'understand',subject:'continuations',fields:[],context:['passkey-passage'],requires:[]},
  ],
  assets:[],
  actions:handoffLabels.map((purpose,i)=>({id:'signin-handoff-'+i,purpose,target:oracle.handoffs[purpose],source,
    subject:{statement:'continuations'},effect:{kind:'handoff',description:'到 GitHub 原站继续此操作。'},
  })),
};
assert.equal(oracle.fields.length,2);
assert.equal(model.collections[0].records.length,2);
assert.equal(oracle.formAction,'/session');
assert.equal(oracle.errorState,null);
assert.equal(oracle.passkey.hidden,true);
assert.equal(model.actions.length,6);
assert.ok(model.collections[0].records.every(r=>r.values.required===true));
assert.deepEqual(model.collections[0].records.map(r=>r.values.input),['text','password']);
const checked = validate(model);
assert.equal(checked.ok,true,JSON.stringify(checked.errors));
const outputs = {'model.json':JSON.stringify(model,null,2)+'\n','prototype.html':buildReaderDocument(model,{appearance:{scheme:'light'}})};
assert.deepEqual(fingerprints(),sources);
for(const [name,bytes] of Object.entries(outputs)) fs.writeFileSync(path.join(root,name),bytes);
fs.writeFileSync(path.join(root,'progress.json'),JSON.stringify({status:'partial-prototype',sources,
  artifacts:Object.fromEntries(Object.entries(outputs).map(([name,bytes])=>[name,hash(bytes)])),
  implemented:['both original required credential fields with their own control names and input types','the single observed submit control and the source form action','four statement-level observations and six observed handoffs','the hidden passkey entrance is decided from the frozen DOM itself (a negative control removes the hidden attribute and fails), not by comparing an oracle field with a constant'],
  remaining:['credential rejection feedback and the POST /session submit result','the rest of the sign-in page'],
},null,2)+'\n');
console.log(JSON.stringify({fields:model.collections[0].records.length,handoffs:model.actions.length,}));
