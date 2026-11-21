import {obligations,verify} from './core.mjs';
import {escape} from './projection.mjs';
const discourseRelationLabels={explains:'解释',supports:'支持',qualifies:'限定',contrasts:'对照'};
export function renderDiscourse(plan,policy){
  const focus=plan.statements.find(s=>s.id===plan.focus),others=plan.statements.filter(s=>s.id!==plan.focus);
  // Presentation choices, not author ordering or hidden business importance.
  const nodes=policy==='reading'?[focus,...others.filter(s=>plan.relations.some(r=>r.type==='qualifies'&&r.from===s.id)),...others.filter(s=>!plan.relations.some(r=>r.type==='qualifies'&&r.from===s.id))]:plan.statements;
  const number=id=>nodes.findIndex(s=>s.id===id)+1;
  const name=id=>plan.statements.find(s=>s.id===id)?.label??'要点 '+number(id);
  const qualifications=s=>{
    const incoming=plan.relations.filter(r=>r.type==='qualifies'&&r.to===s.id);
    return incoming.length?`<aside class="story-qualifiers"><p>阅读时需同时考虑</p><ul>${incoming.map(r=>`<li data-qualification-context="${escape(r.id)}"><a href="#story-node-${escape(r.from)}">${escape(name(r.from))} ↗</a></li>`).join('')}</ul></aside>`:'';
  };
  const relationRow=r=>`<li data-story-relation="${escape(r.id)}" data-relation-type="${r.type}"><a data-end="from" href="#story-node-${escape(r.from)}">${escape(name(r.from))}</a><span data-relation-label>${discourseRelationLabels[r.type]}</span><a data-end="to" href="#story-node-${escape(r.to)}">${escape(name(r.to))}</a></li>`;
  const statement=s=>`<article id="story-node-${escape(s.id)}" class="story-node ${s.id===plan.focus?'story-focus':''}"><header><span>要点 ${number(s.id)}${s.id===plan.focus?' · 当前要理解的内容':''}</span>${s.label?`<h3 data-story-label>${escape(s.label)}</h3>`:''}</header><p data-story-statement="${escape(s.id)}" data-source="${escape(s.source)}">${escape(s.text)}</p>${qualifications(s)}<a class="story-source-link" href="${escape(plan.sources.find(source=>source.id===s.source).url)}" data-statement-source="${escape(s.id)}" target="_blank" rel="noreferrer">来源 ${plan.sources.findIndex(source=>source.id===s.source)+1} ↗</a>${policy==='reading'?`<ul class="story-node-relations">${plan.relations.filter(r=>r.from===s.id).map(relationRow).join('')}</ul>`:''}</article>`;
  const edges=`<section class="story-relationships"><h3>这些陈述怎样关联</h3><ul>${plan.relations.map(relationRow).join('')}</ul></section>`;
  const metadata={model:plan.model,task:plan.task,query:plan.query,sources:plan.sources};
  return `<section class="projection discourse ${policy}" data-policy="${policy}"><header class="result-heading"><div><p class="eyebrow">UNDERSTAND</p><h2>${escape(plan.task.purpose)}</h2></div></header>${policy==='analytical'?edges:''}<div class="story-statements">${nodes.map(statement).join('')}</div><section class="story-sources"><h3>回到原始依据</h3><ol>${plan.sources.map(source=>`<li data-story-source="${escape(source.id)}"><a href="${escape(source.url)}" target="_blank" rel="noreferrer">来源 ${plan.sources.indexOf(source)+1} · ${escape(new URL(source.url).hostname)}</a><p>${escape(source.scope)}</p><code>${escape(source.sha256)}</code></li>`).join('')}</ol></section><details class="evidence"><summary>检查任务与来源声明</summary><pre data-story-contract>${escape(JSON.stringify(metadata))}</pre></details></section>`;
}
export function observeDiscourse(root){
  const metadata=JSON.parse(root.querySelector('[data-story-contract]').textContent),nodes=[...root.querySelectorAll('[data-story-statement]')],byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const statements=nodes.map(node=>({id:node.dataset.storyStatement,text:node.textContent,source:node.dataset.source,...(node.closest('article').querySelector('[data-story-label]')?{label:node.closest('article').querySelector('[data-story-label]').textContent}:{})}));
  const numbers=nodes.map(node=>/^要点 (\d+)/.exec(node.closest('article').querySelector('header span')?.textContent??'')?.[1]);
  if(numbers.some(n=>!n)||new Set(numbers).size!==numbers.length)throw Error('Ambiguous visible statement labels');
  const relations=[...root.querySelectorAll('[data-story-relation]')].map(row=>{
    const type=row.dataset.relationType;if(row.querySelector('[data-relation-label]')?.textContent!==discourseRelationLabels[type])throw Error('Visible relation type mismatch');
    const endpoint=end=>{const a=row.querySelector('[data-end='+end+']'),id=a?.getAttribute('href')?.replace(/^#story-node-/,'');if(!nodes.some(n=>n.dataset.storyStatement===id)||a.textContent!==(statements.find(s=>s.id===id)?.label??'要点 '+numbers[nodes.findIndex(n=>n.dataset.storyStatement===id)]))throw Error('Visible relation endpoint mismatch');return id;};
    return {id:row.dataset.storyRelation,type,from:endpoint('from'),to:endpoint('to')};
  });
  const cues=[...root.querySelectorAll('[data-qualification-context]')],qualifiers=relations.filter(r=>r.type==='qualifies');
  if(cues.length!==qualifiers.length)throw Error('Qualification context is missing');
  for(const r of qualifiers){
    const cue=cues.find(el=>el.dataset.qualificationContext===r.id),node=cue?.closest('article').querySelector('[data-story-statement]'),link=cue?.querySelector('a'),from=statements.find(s=>s.id===r.from),fromLabel=from?.label??'要点 '+numbers[nodes.findIndex(n=>n.dataset.storyStatement===r.from)];
    if(node?.dataset.storyStatement!==r.to||link?.getAttribute('href')!=='#story-node-'+r.from||link.textContent!==fromLabel+' ↗')throw Error('Wrong visible qualification context');
  }
  if(root.querySelectorAll('[data-story-source]').length!==metadata.sources.length)throw Error('Source count mismatch');
  for(const source of metadata.sources){const el=[...root.querySelectorAll('[data-story-source]')].find(el=>el.dataset.storySource===source.id);if(!el||el.querySelector('a')?.getAttribute('href')!==source.url||el.querySelector('p')?.textContent!==source.scope||el.querySelector('code')?.textContent!==source.sha256)throw Error('Source mismatch');}
  for(const statement of statements){const link=[...root.querySelectorAll('[data-statement-source]')].find(el=>el.dataset.statementSource===statement.id);if(link?.getAttribute('href')!==metadata.sources.find(s=>s.id===statement.source)?.url)throw Error('Statement source mismatch');}
  return {model:metadata.model,task:metadata.task,query:metadata.query,sources:byId(metadata.sources),focus:root.querySelector('.story-focus [data-story-statement]')?.dataset.storyStatement,statements:byId(statements),relations:byId(relations)};
}
export function verifyDiscourse(plan,root){try{return verify(obligations(plan),observeDiscourse(root));}catch(error){return {ok:false,errors:[{path:'discourse',message:error.message}]};}}
