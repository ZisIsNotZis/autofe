import {obligations, verify,referenceLabel} from './core.mjs';
import {formatInstant,validInstant} from './temporal.mjs';
import {renderDiscourse,observeDiscourse} from './discourse-projection.mjs';
export const POLICIES=['analytical','reading'];
export const escape = x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=x=>escape(x);
export const display=v=>v===null?'未知':v===true?'是':v===false?'否':String(v);
export const renderValue=(plan,f,value)=>f.type==='reference'&&value!==null?`<span data-reference-label>${escape(referenceLabel(plan,f,value))}</span> <small data-reference-id>${escape(value)}</small>`:f.type==='instant'&&validInstant(value)?`<time datetime="${escape(value)}">${escape(formatInstant(value))}</time>`:escape(display(value));
export function observeValue(el){
  if(el.dataset.null==='true'&&el.textContent==='未知')return null;
  if(el.dataset.type==='boolean'){if(!['是','否'].includes(el.textContent))throw Error('Invalid visible boolean');return el.textContent==='是';}
  if(el.dataset.type==='instant'){
    const time=el.querySelector('time');if(!time)return el.textContent;
    const raw=time.getAttribute('datetime');if(time.textContent!==formatInstant(raw))throw Error('Visible instant does not match its value');return raw;
  }
  return el.dataset.type==='reference'?el.querySelector('[data-reference-id]')?.textContent:el.dataset.type==='number'?Number(el.textContent):el.textContent;
}
const jsonEvidence=(kind,value)=>`<li data-evidence="${kind}"><code>${escape(JSON.stringify(value))}</code></li>`;
export function render(plan,policy='analytical',embedded=false) {
  if(!POLICIES.includes(policy))throw Error('Unknown presentation policy');
  if(plan.kind==='discourse')return renderDiscourse(plan,policy);
  const fact=(r,f,tag)=>`<${tag} data-property="${attr(f.id)}" data-type="${f.type}" data-null="${r.values[f.id]===null}">${renderValue(plan,f,r.values[f.id])}</${tag}>`;
  const label=f=>`<span data-label>${escape(f.label)}</span>${f.unit?` <small data-unit>${escape(f.unit)}</small>`:''}`;
  const records=policy==='analytical'
    ? `<p class="table-hint">↔ 横向滚动查看其余属性，或切换为逐项阅读。</p><div class="table-wrap" tabindex="0" aria-label="${attr(plan.collection.label)}，可横向滚动"><table><thead><tr>${plan.fields.map(f=>`<th scope="col" data-field="${attr(f.id)}">${label(f)}</th>`).join('')}</tr></thead><tbody>${plan.records.map(r=>`<tr data-record="${attr(r.id)}">${plan.fields.map(f=>fact(r,f,'td')).join('')}</tr>`).join('')}</tbody></table></div>`
    : `<div class="dossiers">${plan.records.map((r,i)=>`<article data-record="${attr(r.id)}" class="dossier"><span class="ordinal">${String(i+1).padStart(2,'0')}</span><dl>${plan.fields.map(f=>`<div><dt data-field="${attr(f.id)}">${label(f)}</dt>${fact(r,f,'dd')}</div>`).join('')}</dl></article>`).join('')}</div>`;
  const o=obligations(plan);
  const relationLabels={explains:'解释',supports:'支持',qualifies:'限定',contrasts:'对照'};
  return `<section class="projection" data-policy="${policy}" data-embedded="${embedded}"><header class="result-heading"><div><p class="eyebrow">${escape(plan.task.verb.toUpperCase())} / <span data-collection-label>${escape(plan.collection.label)}</span></p><h2 ${embedded?'':'data-task-purpose'}>${escape(embedded?plan.collection.label:plan.task.purpose)}</h2></div><span class="count" data-record-count>${plan.records.length} / ${plan.collection.total}</span></header>
  <div class="context">${plan.statements.map(s=>`<section>${s.label?`<h3 data-statement-label>${escape(s.label)}</h3>`:''}<p data-statement="${attr(s.id)}" data-source="${attr(s.source)}">${escape(s.text)}</p></section>`).join('')}</div>
  <p class="coverage"><span data-coverage-kind>${escape(plan.collection.coverage.kind)}</span> <span class="scope-text" data-coverage-description>${escape(plan.collection.coverage.description)}</span> <time data-coverage-at>${escape(plan.collection.coverage.asOf)}</time></p>
  ${plan.records.length?records:'<div class="empty"><h3>没有匹配的记录</h3><p>请修改查询。这不表示来源中不存在相关对象。</p></div>'}
  <details class="evidence"><summary>检查本次投影的语义义务与来源</summary><p>顺序依据：${escape(plan.collection.order.meaning)}</p>
  <ul>${plan.relations.map(r=>`<li class="relation">${escape(r.from)} <strong>${relationLabels[r.type]}</strong> ${escape(r.to)}</li>`).join('')}</ul>
  <ul class="source-list">${plan.sources.map(s=>`<li data-source-evidence="${attr(s.id)}"><a href="${attr(s.url)}" target="_blank" rel="noreferrer">${escape(new URL(s.url).hostname)}</a><p>${escape(s.scope)}</p><code>${escape(s.sha256)}</code></li>`).join('')}</ul>
  <ul class="machine-evidence">${['model','task','collection','fields','relations','sources','query'].map(k=>jsonEvidence(k,o[k])).join('')}</ul></details></section>`;
}

// Facts and statements come from actual rendered ownership and text, not the plan.
// Remaining metadata is inspected verbatim in a visible, expandable evidence block.
export function observe(root) {
  if(root.querySelector('[data-story-contract]'))return observeDiscourse(root);
  const result={};
  for(const el of root.querySelectorAll('[data-evidence]')) {
    const key=el.dataset.evidence;
    if(key in result) throw Error('Duplicate evidence key: '+key);
    result[key]=JSON.parse(el.textContent);
  }
  const rows=[...root.querySelectorAll('[data-record]')];
  const headers=[...root.querySelectorAll('th[data-field]')].map(el=>el.dataset.field);
  if(headers.length&&JSON.stringify(headers)!==JSON.stringify(result.fields.map(f=>f.id)))throw Error('Rendered column order mismatch');
  for(const row of rows){
    const properties=[...row.querySelectorAll('[data-property]')].map(el=>el.dataset.property);
    if(JSON.stringify(properties)!==JSON.stringify(result.fields.map(f=>f.id)))throw Error('Rendered property order mismatch');
    for(const dt of row.querySelectorAll('dt[data-field]'))if(dt.nextElementSibling?.dataset.property!==dt.dataset.field)throw Error('Rendered label/value association mismatch');
  }
  result.recordOrder=rows.map(el=>el.dataset.record);
  result.facts=rows.flatMap(row=>[...row.querySelectorAll('[data-property]')].map(el=>({
    record:row.dataset.record,property:el.dataset.property,type:el.dataset.type,
    value:observeValue(el),...(el.dataset.type==='reference'&&observeValue(el)!==null?{label:el.querySelector('[data-reference-label]')?.textContent}:{}),
  })));
  for(const el of root.querySelectorAll('[data-field]')) {
    const f=result.fields.find(f=>f.id===el.dataset.field);
    if(!f||el.querySelector('[data-label]')?.textContent!==f.label||(el.querySelector('[data-unit]')?.textContent??'')!==(f.unit??''))throw Error('Rendered field definition mismatch');
  }
  if(root.querySelectorAll('[data-source-evidence]').length!==result.sources.length)throw Error('Rendered source count mismatch');
  for(const s of result.sources){
    const el=[...root.querySelectorAll('[data-source-evidence]')].find(el=>el.dataset.sourceEvidence===s.id);
    if(!el||el.querySelector('a')?.getAttribute('href')!==s.url||el.querySelector('p')?.textContent!==s.scope||el.querySelector('code')?.textContent!==s.sha256)throw Error('Rendered source mismatch');
  }
  result.statements=[...root.querySelectorAll('[data-statement]')].map(el=>({id:el.dataset.statement,text:el.textContent,source:el.dataset.source,...(el.parentElement.querySelector('[data-statement-label]')?{label:el.parentElement.querySelector('[data-statement-label]').textContent}:{})}));
  const projection=root.matches('.projection')?root:root.querySelector('.projection');
  if(projection.dataset.embedded!=='true'&&root.querySelector('[data-task-purpose]')?.textContent!==result.task.purpose)throw Error('Visible task purpose mismatch');
  if(root.querySelector('[data-collection-label]')?.textContent!==result.collection.label||root.querySelector('[data-record-count]')?.textContent!==rows.length+' / '+result.collection.total)throw Error('Visible collection identity or count mismatch');
  if(root.querySelector('[data-coverage-kind]')?.textContent!==result.collection.coverage.kind||root.querySelector('[data-coverage-description]')?.textContent!==result.collection.coverage.description||root.querySelector('[data-coverage-at]')?.textContent!==result.collection.coverage.asOf)throw Error('Visible coverage mismatch');
  return result;
}
export function verifyDOM(plan,root){
  try{return verify(obligations(plan),observe(root));}
  catch(e){return {ok:false,errors:[{path:'projection',message:e.message}]};}
}
export function revealEvidenceTarget(event,root){
  const link=event.target.closest('a[href^="#story-data-"]');if(!link)return;
  const target=root.ownerDocument.getElementById(link.getAttribute('href').slice(1));if(!target||!root.contains(target))return;
  for(const detail of target.querySelectorAll('.story-data-details'))detail.open=true;
}
