import {compile,validate,obligations,verify} from '../core.mjs';
import {render,observe,verifyDOM,escape,revealEvidenceTarget} from '../projection.mjs';
const embedded=globalThis.AUTOFE_DATA;
const data=embedded??{models:await Promise.all(['ni-rates','bank-holidays','earthquake-events','reflow-story','quake-snapshot-story'].map(async name=>(await fetch('../models/'+name+'.json')).json())),audit:await(await fetch('../legacy-audit.json')).json()};
let model=data.models[0],taskId=model.tasks[0].id,mode='analytical',plan,query={};
const $=s=>document.querySelector(s);
const labels=['费率查找与对照','事件与适用范围','有序事件集合','理解要求与例外','主张与观测依据'];
const subtitles=['取代表格声明','取代横幅声明','取代滚动声明','不伪造记录集合','事实进入同一个故事'];
function refreshCases(){
  $('#cases').innerHTML=data.models.map((m,i)=>`<button class="case-button" data-case="${i}" aria-current="${model.id===m.id}"><span class="case-number">0${i+1}</span><span><strong>${labels[i]}</strong><small>${subtitles[i]}</small></span></button>`).join('');
  for(const b of document.querySelectorAll('[data-case]'))b.onclick=()=>{model=structuredClone(data.models[Number(b.dataset.case)]);taskId=model.tasks[0].id;query={};$('#query-value').value='';refreshCases();refreshModel();draw();};
}
function refreshModel(){
  $('#case-description').textContent=model.description;
  $('#case-scope').textContent=model.sources.map(s=>s.scope).join(' ');
  $('#model-editor').value=JSON.stringify(model,null,2);$('#model-errors').textContent='';
  const task=model.tasks.find(t=>t.id===taskId),collection=model.collections.find(c=>c.id===task.subject),concept=model.concepts.find(c=>c.id===collection?.concept);
  $('.query').hidden=!collection;
  $('#query-property').innerHTML=task.fields.map(id=>`<option value="${escape(id)}">${escape(concept.properties.find(f=>f.id===id).label)}</option>`).join('');
  let taskSelect=$('#task-select');
  if(taskSelect)taskSelect.remove();
  if(model.tasks.length>1){
    taskSelect=document.createElement('select');taskSelect.id='task-select';taskSelect.setAttribute('aria-label','选择业务任务');taskSelect.className='secondary';
    taskSelect.innerHTML=model.tasks.map(t=>`<option value="${escape(t.id)}">${escape(t.purpose)}</option>`).join('');taskSelect.value=taskId;
    $('.boundary-note').prepend(taskSelect);taskSelect.onchange=()=>{taskId=taskSelect.value;query={};$('#query-value').value='';refreshModel();draw();};
  }
}
function draw(){
  plan=compile(model,taskId,query);$('#output').innerHTML=render(plan,mode);
  for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===mode);
  const result=verifyDOM(plan,$('#output'));
  $('#verification').textContent=result.ok?plan.kind==='discourse'?`✓ ${plan.statements.length} 项陈述 · ${plan.relations.length} 项关系${plan.evidence?.length?' · '+plan.evidence.reduce((n,p)=>n+p.records.length*p.fields.length,0)+' 项证据事实':''}已核对`:`✓ ${plan.records.length*plan.fields.length} 项事实 · 归属与上下文一致`:'发现语义义务不一致';
  $('#verification').classList.toggle('bad',!result.ok);
  for(const b of document.querySelectorAll('[data-probe="swap"],[data-probe="order"]'))b.disabled=(plan.records?.length??0)<2;
  document.querySelector('[data-probe="relation"]').disabled=plan.kind!=='discourse'||!plan.relations.length;
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;draw();};
function search(){const value=$('#query-value').value;query=value?{[$('#query-property').value]:value}:{};draw();}
$('#query-value').oninput=search;$('#query-property').onchange=search;
$('#clear-query').onclick=()=>{$('#query-value').value='';query={};draw();};
$('#apply-model').onclick=()=>{
  try{
    const candidate=JSON.parse($('#model-editor').value),v=validate(candidate);
    if(!v.ok){$('#model-errors').textContent=v.errors.map(e=>e.path+': '+e.message).join('\n');return;}
    model=candidate;taskId=model.tasks[0].id;query={};$('#query-value').value='';refreshModel();draw();$('#model-errors').textContent='模型有效，已重新投影。';
  }catch(e){$('#model-errors').textContent=e.message;}
};
for(const b of document.querySelectorAll('[data-probe]'))b.onclick=()=>{
  const kind=b.dataset.probe;
  let result,explanation;
  if(kind==='layout'){
    const bad=structuredClone(model);bad.layout='banner';result=validate(bad);explanation='业务输入不能指定 layout，即使它的值只是一个组件名称。';
  }else{
    const clone=$('#output').cloneNode(true);
    if(kind==='swap'){
      const rows=clone.querySelectorAll('[data-record]');let pair;
      for(const f of plan.fields){const a=rows[0].querySelector(`[data-property="${CSS.escape(f.id)}"]`),b=rows[1].querySelector(`[data-property="${CSS.escape(f.id)}"]`);if(a.textContent!==b.textContent){pair=[a,b];break;}}
      if(!pair){$('#probe-result').textContent='前两条记录的值完全相同，无法构造有意义的值交换反例。';return;}
      const [a,c]=pair;[a.textContent,c.textContent]=[c.textContent,a.textContent];
      explanation='全页文字集合没变，但值不再属于正确的记录。按身份核对拒绝该输出。';
    }
    if(kind==='condition'){
      if(plan.kind==='discourse'){const id=plan.relations.find(r=>r.type==='qualifies')?.from;clone.querySelector('[data-story-statement="'+id+'"]')?.closest('article').remove();}
      else clone.querySelector('[data-statement]')?.remove();explanation='主体事实或主张不变，但限定其适用范围的内容被删除。';
    }
    if(kind==='relation'){
      const relation=clone.querySelector('[data-story-relation]'),target=relation.querySelector('[data-end=to]'),other=plan.statements.find(s=>s.id!==target.getAttribute('href').replace('#story-node-',''));
      target.setAttribute('href','#story-node-'+other.id);explanation='所有陈述仍在，但真实显示的限定箭头已指向错误对象。';
    }
    if(kind==='order'){const rows=clone.querySelectorAll('[data-record]');rows[0].before(rows[1]);explanation='按业务定义的时间或类别顺序也是义务，不能被表现策略静默改写。';}
    result=verifyDOM(plan,clone);
  }
  $('#probe-result').className='probe-result '+(!result.ok?'rejected':'');
  $('#probe-result').innerHTML=`<strong>${result.ok?'未拒绝，请调查':'反例已被拒绝'}</strong><p>${escape(explanation)}</p><p>${escape(result.errors.map(e=>e.path).join(' · '))}</p>`;
};
const featured=['_intent','_primary','_fields','_scope','_rel','table','paginator','login','level','one action per element'];
$('#output').addEventListener('click',event=>revealEvidenceTarget(event,$('#output')));
$('#audit-count').textContent=data.audit.length+' 项语法表面已审计 · 展示关键项';
$('#audit').innerHTML=data.audit.filter(r=>featured.includes(r.name)&&(r.name!=='table'||r.group==='composite')).map(r=>`<details><summary><code>${escape(r.name)}</code><span>${escape(r.decision)}</span></summary><p>${escape(r.reason)}</p><p>验收：${escape(r.test)}</p></details>`).join('');
refreshCases();refreshModel();draw();
globalThis.semanticLab={get model(){return model;},get plan(){return plan;},get mode(){return mode;},verify:()=>verifyDOM(plan,$('#output'))};
