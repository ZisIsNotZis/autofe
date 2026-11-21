import {obligations,verify} from './core.mjs';
import {escape,render,observe} from './projection.mjs';
const discourseRelationLabels={explains:'解释',supports:'支持',qualifies:'限定',contrasts:'对照'};
const discourseContexts=[
  {type:'qualifies',attribute:'data-qualification-context',className:'story-qualifiers',label:'阅读时需同时考虑'},
  {type:'supports',attribute:'data-support-context',className:'story-support',label:'这项说明的依据'},
  {type:'explains',attribute:'data-explanation-context',className:'story-explanation',label:'相关解释'},
];
export function renderDiscourse(plan,policy){
  const focus=plan.statements.find(s=>s.id===plan.focus),others=plan.statements.filter(s=>s.id!==plan.focus),evidence=plan.evidence??[];
  const qualifies=s=>plan.relations.some(r=>r.type==='qualifies'&&r.from===s.id);
  const nodes=policy==='reading'?[focus,...others.filter(qualifies),...others.filter(s=>!qualifies(s))]:plan.statements;
  const endpoint=id=>{
    const statement=nodes.find(s=>s.id===id),facts=evidence.find(p=>p.collection.id===id);
    if(statement)return {name:statement.label??'要点 '+(nodes.indexOf(statement)+1),href:'#story-node-'+id};
    if(facts)return {name:facts.collection.label,href:'#story-data-'+id};
    if(id===plan.task.id)return {name:plan.task.purpose,href:'#story-task-'+id};
    throw Error('Unrendered semantic endpoint: '+id);
  };
  const link=(id,attributes='')=>{const target=endpoint(id);return `<a ${attributes} href="${escape(target.href)}">${escape(target.name)}</a>`;};
  const qualifications=id=>discourseContexts.map(context=>{
    const incoming=plan.relations.filter(r=>r.type===context.type&&r.to===id);
    return incoming.length?`<aside class="story-context ${context.className}"><p>${context.label}</p><ul>${incoming.map(r=>`<li ${context.attribute}="${escape(r.id)}"><a href="${escape(endpoint(r.from).href)}">${escape(endpoint(r.from).name)} ↗</a></li>`).join('')}</ul></aside>`:'';
  }).join('');
  const relationRow=r=>`<li data-story-relation="${escape(r.id)}" data-relation-type="${r.type}">${link(r.from,'data-end="from"')}<span data-relation-label>${discourseRelationLabels[r.type]}</span>${link(r.to,'data-end="to"')}</li>`;
  const outgoing=id=>policy==='reading'?`<ul class="story-node-relations">${plan.relations.filter(r=>r.from===id).map(relationRow).join('')}</ul>`:'';
  const statement=s=>`<article id="story-node-${escape(s.id)}" class="story-node ${s.id===plan.focus?'story-focus':''}"><header><span>要点 ${nodes.indexOf(s)+1}${s.id===plan.focus?' · 当前要理解的内容':''}</span>${s.label?`<h3 data-story-label>${escape(s.label)}</h3>`:''}</header><p data-story-statement="${escape(s.id)}" data-source="${escape(s.source)}">${escape(s.text)}</p>${qualifications(s.id)}<a class="story-source-link" href="${escape(plan.sources.find(source=>source.id===s.source).url)}" data-statement-source="${escape(s.id)}" target="_blank" rel="noreferrer">来源 ${plan.sources.findIndex(source=>source.id===s.source)+1} ↗</a>${outgoing(s.id)}</article>`;
  const facts=evidence.map(p=>`<section class="story-data" data-story-evidence="${escape(p.collection.id)}" id="story-data-${escape(p.collection.id)}"><header><p class="eyebrow">可核查的事实依据</p><h3 data-evidence-label>${escape(p.collection.label)}</h3></header>${qualifications(p.collection.id)}${outgoing(p.collection.id)}<details class="story-data-details" ${policy==='analytical'?'open':''}><summary>查看 <span data-evidence-count>${p.records.length}</span> 条完整记录</summary>${render(p,policy,true)}</details></section>`).join('');
  const edges=`<section class="story-relationships"><h3>这些内容怎样关联</h3><ul>${plan.relations.map(relationRow).join('')}</ul></section>`;
  const metadata={model:plan.model,task:plan.task,query:plan.query,sources:plan.sources};
  return `<section class="projection discourse ${policy}" data-policy="${policy}"><header class="result-heading" data-story-task="${escape(plan.task.id)}" id="story-task-${escape(plan.task.id)}"><div><p class="eyebrow">UNDERSTAND</p><h2 data-story-purpose>${escape(plan.task.purpose)}</h2>${qualifications(plan.task.id)}${outgoing(plan.task.id)}</div></header>${policy==='analytical'?edges:''}<div class="story-statements">${nodes.map(statement).join('')}</div>${facts}<section class="story-sources"><h3>回到原始依据</h3><ol>${plan.sources.map((source,i)=>`<li data-story-source="${escape(source.id)}"><a href="${escape(source.url)}" target="_blank" rel="noreferrer">来源 ${i+1} · ${escape(new URL(source.url).hostname)}</a><p>${escape(source.scope)}</p><code>${escape(source.sha256)}</code></li>`).join('')}</ol></section><details class="evidence"><summary>检查任务与来源声明</summary><pre data-story-contract>${escape(JSON.stringify(metadata))}</pre></details></section>`;
}
export function observeDiscourse(root){
  const metadata=JSON.parse(root.querySelector('[data-story-contract]').textContent),nodes=[...root.querySelectorAll('[data-story-statement]')],byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const task=root.querySelector('[data-story-task]');if(task?.dataset.storyTask!==metadata.task.id||task.querySelector('[data-story-purpose]')?.textContent!==metadata.task.purpose)throw Error('Visible task purpose mismatch');
  const statements=nodes.map(node=>({id:node.dataset.storyStatement,text:node.textContent,source:node.dataset.source,...(node.closest('article').querySelector('[data-story-label]')?{label:node.closest('article').querySelector('[data-story-label]').textContent}:{})}));
  const numbers=nodes.map(node=>/^要点 (\d+)/.exec(node.closest('article').querySelector('header span')?.textContent??'')?.[1]);
  if(numbers.some(n=>!n)||new Set(numbers).size!==numbers.length)throw Error('Ambiguous visible statement labels');
  const endpoints=new Map(statements.map((s,i)=>['#story-node-'+s.id,{id:s.id,name:s.label??'要点 '+numbers[i]}]));
  endpoints.set('#story-task-'+metadata.task.id,{id:metadata.task.id,name:task.querySelector('[data-story-purpose]').textContent});
  const evidence=[...root.querySelectorAll('[data-story-evidence]')].map(section=>{
    const projection=section.querySelector('.projection'),facts=observe(projection),id=section.dataset.storyEvidence,label=section.querySelector('[data-evidence-label]')?.textContent;
    if(id!==facts.collection.id||label!==facts.collection.label||Number(section.querySelector('[data-evidence-count]')?.textContent)!==facts.recordOrder.length)throw Error('Wrong visible evidence identity or count');
    if(endpoints.has('#story-data-'+id))throw Error('Duplicate evidence identity');endpoints.set('#story-data-'+id,{id,name:label});return facts;
  }).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'));
  const follow=a=>{const target=endpoints.get(a?.getAttribute('href'));if(!target||a.textContent!==target.name)throw Error('Visible relation endpoint mismatch');return target.id;};
  const relations=[...root.querySelectorAll('[data-story-relation]')].map(row=>{
    const type=row.dataset.relationType;if(row.querySelector('[data-relation-label]')?.textContent!==discourseRelationLabels[type])throw Error('Visible relation type mismatch');
    return {id:row.dataset.storyRelation,type,from:follow(row.querySelector('[data-end=from]')),to:follow(row.querySelector('[data-end=to]'))};
  });
  for(const context of discourseContexts){
    const cues=[...root.querySelectorAll('['+context.attribute+']')],attached=relations.filter(r=>r.type===context.type);
    if(cues.length!==attached.length)throw Error('Required '+context.type+' context is missing');
    for(const r of attached){
      const cue=cues.find(el=>el.getAttribute(context.attribute)===r.id),owner=cue?.closest('article,[data-story-task],[data-story-evidence]'),ownerId=owner?.dataset.storyTask??owner?.dataset.storyEvidence??owner?.querySelector('[data-story-statement]')?.dataset.storyStatement;
      const link=cue?.querySelector('a'),from=endpoints.get(link?.getAttribute('href'));
      if(ownerId!==r.to||from?.id!==r.from||link?.textContent!==from.name+' ↗')throw Error('Wrong visible '+context.type+' context');
    }
  }
  if(root.querySelectorAll('[data-story-source]').length!==metadata.sources.length)throw Error('Source count mismatch');
  for(const source of metadata.sources){const el=[...root.querySelectorAll('[data-story-source]')].find(el=>el.dataset.storySource===source.id);if(!el||el.querySelector('a')?.getAttribute('href')!==source.url||el.querySelector('p')?.textContent!==source.scope||el.querySelector('code')?.textContent!==source.sha256)throw Error('Source mismatch');}
  for(const s of statements){const link=[...root.querySelectorAll('[data-statement-source]')].find(el=>el.dataset.statementSource===s.id);if(link?.getAttribute('href')!==metadata.sources.find(source=>source.id===s.source)?.url)throw Error('Statement source mismatch');}
  return {model:metadata.model,task:metadata.task,query:metadata.query,sources:byId(metadata.sources),focus:root.querySelector('.story-focus [data-story-statement]')?.dataset.storyStatement,statements:byId(statements),relations:byId(relations),...(evidence.length?{evidence}:{})};
}
export function verifyDiscourse(plan,root){try{return verify(obligations(plan),observeDiscourse(root));}catch(error){return {ok:false,errors:[{path:'discourse',message:error.message}]};}}
