// Evidence-bound review tool; business frontend remains shared and site-independent.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const read=async file=>JSON.parse(await fs.readFile(file,'utf8')),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const files=new Map(),cases=[];
const statOrNull=async p=>{try{await fs.access(p);return true}catch{return false}};
const image=bytes=>{assert.equal(bytes.subarray(1,4).toString(),'PNG');const file='images/'+hash(bytes)+'.png';files.set(file,bytes);return {file,naturalWidth:bytes.readUInt32BE(16)};};
for(const entry of await fs.readdir(path.join(root,'cases'),{withFileTypes:true})){
  if(!entry.isDirectory())continue;
  const dir=path.join(root,'cases',entry.name);
  try{await fs.access(path.join(dir,'prototype-checks.json'));}catch{continue;}
  const definition=await read(path.join(dir,'case.json')),progressBytes=await fs.readFile(path.join(dir,'progress.json')),progress=JSON.parse(progressBytes),checksBytes=await fs.readFile(path.join(dir,'prototype-checks.json')),checks=JSON.parse(checksBytes);
  assert.equal(checks.ok,true,entry.name+' must pass before exhibition');assert.equal(checks.sourceBuildSHA256,hash(progressBytes));assert.equal(checks.checkScriptSHA256,hash(await fs.readFile(path.join(dir,'check-prototype.mjs'))));
  // #1216: `ok` only means "the checks in this case's file hold". Admission to the exhibit means the
  // business tasks were actually completed, which is `websitePassed`. `null` (never computed) is NOT
  // a pass; it is refused with its own reason so "nothing was declared" can never read as "passed".
  if(checks.websitePassed!==true){
    const why=checks.websitePassed===null||checks.websitePassed===undefined?
      'no computed website verdict (websitePassed is '+JSON.stringify(checks.websitePassed??null)+'; a case with no declared task face has nothing that could be verified)':
      'the computed website verdict is false ('+(checks.taskVerdict?.reason??'no reason recorded')+')';
    assert.equal(checks.websitePassed,true,entry.name+' cannot be exhibited: '+why);
  }
  assert.ok(checks.checkDependencies&&checks.snapshots?.length,'Checks must bind tools and observed scenes');
  for(const [file,expected]of Object.entries({...progress.sources,...progress.artifacts,...checks.artifacts,...checks.checkDependencies}))assert.equal(hash(await fs.readFile(path.resolve(dir,file))),expected,'Stale comparison input: '+entry.name+'/'+file);
  const capture=await read(path.join(root,definition.source.capture)),views=[];
  for(const shot of checks.snapshots){
    assert.equal(shot.policy,'reading');assert.ok([390,1440].includes(shot.width));assert.ok(checks.artifacts[shot.artifact]);
    const source=capture.views.find(v=>v.width===shot.width);assert.ok(source);
    const sourceBytes=await fs.readFile(path.join(root,path.dirname(definition.source.capture),source.artifact));assert.equal(hash(sourceBytes),source.sha256);
    const generated=await fs.readFile(path.join(dir,shot.artifact));assert.equal(hash(generated),checks.artifacts[shot.artifact]);
    views.push({...shot,source:image(sourceBytes),generated:image(generated)});
  }
  // #1225: the declared task face must be bound to the run that verified it. Without this, appending a
  // new required task to declared-tasks.json after the fact left the old green in place -- the exhibit
  // would carry a passing verdict for a scope that was never verified. Both directions of absence are
  // refused: a face with no recorded digest, and a recorded digest with no face.
  const facePath=path.join(dir,'declared-tasks.json');
  let declaredTasksSHA256=null;
  if(await statOrNull(facePath)){
    const faceBytes=await fs.readFile(facePath);declaredTasksSHA256=hash(faceBytes);
    assert.equal(checks.declaredTasksSHA256,declaredTasksSHA256,entry.name+' cannot be exhibited: the declared task face was changed after this case was verified, so the recorded verdict covers a different scope; re-run this case\'s checks');
  }else{
    assert.equal(checks.declaredTasksSHA256,undefined,entry.name+' cannot be exhibited: the checks record a declared task face that is no longer on disk, so the recorded verdict cannot be reproduced');
  }
  const reader='readers/'+entry.name+'.html';files.set(reader,await fs.readFile(path.join(dir,'prototype.html')));
  cases.push({id:definition.id,slug:entry.name,title:checks.modelLabel??definition.id,goal:definition.goal,reader,sourceURL:capture.url??definition.source.url,capturedAt:capture.at,views,scenarios:checks.scenarios.length,websitePassed:checks.websitePassed,declaredTasksSHA256,sourceBuildSHA256:hash(progressBytes),checksSHA256:hash(checksBytes),remaining:progress.remaining??[]});
}
assert.ok(cases.length,'No checked cases');
const inventory=await read(path.join(root,'inventory.json')),items=inventory.entries;assert.equal(items.length,40);
const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const script=`const cases=${JSON.stringify(cases)};const caseSelect=document.querySelector('#case'),sceneSelect=document.querySelector('#scene'),widthSelect=document.querySelector('#width');function current(){return cases.find(c=>c.slug===caseSelect.value)}function scenes(){const c=current();sceneSelect.replaceChildren(...[...new Map(c.views.map(v=>[v.scene,v.title])).entries()].map(([id,title])=>new Option(title,id)));document.querySelector('#goal').textContent=c.goal;document.querySelector('#scope').textContent=c.scenarios+' actual device / task / presentation checks. Partial prototype; full website quality and story completeness remain unverified.';document.querySelector('#reader').href=c.reader;document.querySelector('#original').href=c.sourceURL;document.querySelector('#captured').textContent=c.capturedAt;show()}function show(){const c=current(),v=c.views.find(v=>v.scene===sceneSelect.value&&v.width===Number(widthSelect.value));if(!v)throw Error('Missing verified scene');for(const kind of ['source','generated']){const img=document.querySelector('[data-view='+kind+']');img.src=v[kind].file;img.style.width=Math.min(v.width,v[kind].naturalWidth)+'px';img.alt=c.title+' '+kind+' '+v.width;img.closest('.pane').scrollTop=0;}document.querySelector('#query').textContent=Object.keys(v.query).length?'Query: '+JSON.stringify(v.query):'Whole task, no filter';}caseSelect.onchange=scenes;sceneSelect.onchange=show;widthSelect.onchange=show;scenes();`;
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AutoFE comparison</title><style>body{margin:0;background:#101115;color:#eee;font:16px/1.65 system-ui,sans-serif}main{max-width:1800px;margin:auto;padding:32px}a{color:#c2c5ff}h1{font-size:32px;letter-spacing:-1px}p{max-width:90ch;color:#bbb}.controls{display:flex;gap:16px;flex-wrap:wrap}label{display:grid;gap:4px}select{font:inherit;max-width:100%;padding:8px;background:#202128;color:white;border:1px solid #555;border-radius:8px}.comparison{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}.comparison>section{min-width:0}.pane{height:75vh;overflow:auto;border:1px solid #383942;background:#090a0b;text-align:center}.pane img{display:block;width:auto;height:auto;max-width:100%;margin:auto}h2{font-size:18px}table{width:100%;table-layout:fixed;border-collapse:collapse}td,th{overflow-wrap:anywhere;text-align:left;border-bottom:1px solid #383942;padding:10px}small{color:#aaa}@media(max-width:760px){main{padding:18px}.comparison{grid-template-columns:1fr}.pane{height:65vh}.controls{display:grid;grid-template-columns:minmax(0,1fr)}.controls label{min-width:0;grid-template-columns:minmax(0,1fr)}.controls select{min-width:0;width:100%;box-sizing:border-box}}</style>`;
const chineseHTML=html+`<main><h1>原站与生成结果</h1>
<p>当前 ${cases.length} 个开发样本使用同一份通用引擎。按业务任务切换对照；一个任务截图不代表整站所有内容。所有案例均为部分原型，尚无网站通过或整体完成的结论。</p>
<div class="controls"><label>案例<select id="case">${cases.map(c=>`<option value="${escape(c.slug)}">${escape(c.title)}</option>`).join('')}</select></label><label>业务任务<select id="scene"></select></label><label>比较宽度<select id="width"><option value="390">手机 · 390 px</option><option value="1440" selected>桌面 · 1440 px</option></select></label></div>
<p id="goal"></p><p><a id="reader" href="${cases[0].reader}">打开可操作的生成网页 →</a> · <a id="original" href="${escape(cases[0].sourceURL)}" target="_blank" rel="noreferrer">来源网页</a></p>
<p><small>来源捕获：<span id="captured"></span> · <span id="query"></span></small></p>
<div class="comparison"><section><h2>来源网页 · 完整捕获</h2><div class="pane"><img data-view="source" alt="来源完整截图"></div></section><section><h2>共享引擎 · 当前业务任务</h2><div class="pane"><img data-view="generated" alt="生成任务截图"></div></section></div>
<p id="scope"></p><h2>原始对标清单</h2><p>40 份旧模型已恢复。旧报告不计作新引擎通过；下表保留未完成状态。</p><table><thead><tr><th>案例</th><th>当前状态</th></tr></thead><tbody>${items.map(item=>`<tr><td>${escape(item.id)}</td><td>${cases.some(c=>c.id===item.id)?'部分原型，尚未通过':'新引擎尚未完整验证'}</td></tr>`).join('')}</tbody></table><p><small>两侧可独立滚动；截图适应可用宽度，不向上放大。生成网页内可切换全部任务及表现。</small></p></main><script type="module">${script}</script></html>`;
files.set('lab.html',Buffer.from(chineseHTML));
const manifest={kind:'benchmark-exhibit',websitePassed:cases.every(c=>c.websitePassed===true),// #1225: the manifest map must carry `declaredTasksSHA256` as well, otherwise the exhibit identity does
  // not move when the declared scope moves -- an exhibit could be re-addressed under a new scope while
  // keeping the old identity. It must move with the face, and must not move with a repack alone.
  cases:cases.map(({id,slug,sourceBuildSHA256,checksSHA256,declaredTasksSHA256,websitePassed,views})=>({id,slug,sourceBuildSHA256,checksSHA256,declaredTasksSHA256,websitePassed,snapshots:views.map(({scene,task,query,width})=>({scene,task,query,width}))})),files:Object.fromEntries([...files].map(([file,bytes])=>[file,hash(bytes)]))},identity=hash(JSON.stringify(manifest)),destination=path.resolve(root,'../.cache/benchmark-exhibits',identity);
for(const [file,bytes]of files){await fs.mkdir(path.dirname(path.join(destination,file)),{recursive:true});await fs.writeFile(path.join(destination,file),bytes);}
await fs.writeFile(path.join(destination,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');await fs.writeFile(path.resolve(root,'../.cache/benchmark-exhibits/current.json'),JSON.stringify({identity,directory:destination},null,2)+'\n');console.log(JSON.stringify({ok:true,cases:cases.length,directory:destination,websitePassed:cases.every(c=>c.websitePassed===true)}));
