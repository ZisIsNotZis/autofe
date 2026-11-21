import {obligations,verify} from './core.mjs';
import {escape,render,observe} from './projection.mjs';
import {renderResources,observeResources,assertContentReachable} from './resources.mjs';
import {uiText,relationLabels} from './ui-text.mjs';
const discourseContexts=language=>{const t=uiText(language);return [
  {type:'qualifies',attribute:'data-qualification-context',className:'story-qualifiers',label:t.ctxQualifies},
  {type:'supports',attribute:'data-support-context',className:'story-support',label:t.ctxSupports},
  {type:'explains',attribute:'data-explanation-context',className:'story-explanation',label:t.ctxExplains},
];};
export function renderDiscourse(plan,policy,context={}){
  const t=uiText(context.language),rel=relationLabels(context.language),contexts=discourseContexts(context.language),lang=context.language??'zh-CN';
  const publication=context.experience==='publication'&&policy==='reading',taskHeading=context.experience==='publication'&&policy==='analytical'?'h1':'h2';
  const focus=plan.statements.find(s=>s.id===plan.focus),others=plan.statements.filter(s=>s.id!==plan.focus),evidence=plan.evidence??[];
  // A unique explanatory parent gives locality; shared evidence stays addressable once.
  const inlineParent=p=>{const edges=plan.relations.filter(r=>r.from===p.collection.id&&r.type==='explains');return publication&&edges.length===1&&plan.statements.some(s=>s.id===edges[0].to)?edges[0].to:null;};
  const qualifies=s=>plan.relations.some(r=>r.type==='qualifies'&&r.from===s.id);
  // #1544: a statement whose only job against the focus is to qualify it (bounds it, explains none of
  // it) is read AFTER the statements that carry the focus's own content. Scope read before content makes
  // a reader judge a boundary before knowing what it bounds. Nothing is removed, hidden or re-sourced;
  // only the reading order changes, and only for a statement that merely bounds the focus.
  const explainsFocus=s=>plan.relations.some(r=>r.type==='explains'&&r.to===plan.focus&&r.from===s.id);
  const onlyBoundsFocus=s=>qualifies(s)&&!explainsFocus(s)&&plan.relations.some(r=>r.type==='qualifies'&&r.to===plan.focus&&r.from===s.id);
  const nodes=policy==='reading'?[focus,...others.filter(s=>qualifies(s)&&!onlyBoundsFocus(s)),...others.filter(s=>!qualifies(s)),...others.filter(onlyBoundsFocus)]:plan.statements;
  const endpoint=id=>{
    const statement=nodes.find(s=>s.id===id),facts=evidence.find(p=>p.collection.id===id);
    if(statement)return {name:statement.label??t.pointPrefix+(nodes.indexOf(statement)+1),href:'#story-node-'+id};
    if(facts)return {name:facts.collection.label,href:'#story-data-'+id};
    if(id===plan.task.id)return {name:plan.task.purpose,href:'#story-task-'+id};
    throw Error('Unrendered semantic endpoint: '+id);
  };
  const link=(id,attributes='')=>{const target=endpoint(id);return `<a ${attributes} href="${escape(target.href)}">${escape(target.name)}</a>`;};
  const qualifications=id=>contexts.map(context=>{
    const incoming=plan.relations.filter(r=>r.type===context.type&&r.to===id);
    const links=incoming.map(r=>`<li ${context.attribute}="${escape(r.id)}"><a href="${escape(endpoint(r.from).href)}">${escape(endpoint(r.from).name)} ↗</a></li>`).join('');
    if(!incoming.length)return '';
    return publication&&context.type!=='qualifies'?`<details class="story-context ${context.className}"><summary lang="${lang}">${context.label} · ${incoming.length}</summary><ul>${links}</ul></details>`:`<aside class="story-context ${context.className}"><p lang="${lang}">${context.label}</p><ul>${links}</ul></aside>`;
  }).join('');
  const relationRow=r=>`<li data-story-relation="${escape(r.id)}" data-relation-type="${r.type}">${link(r.from,'data-end="from"')}<span data-relation-label lang="${lang}">${rel[r.type]}</span>${link(r.to,'data-end="to"')}</li>`;
  const outgoing=id=>policy==='reading'&&!publication?`<ul class="story-node-relations">${plan.relations.filter(r=>r.from===id).map(relationRow).join('')}</ul>`:'';
  const statement=s=>`<article data-semantic-owner="statement" data-semantic-owner-id="${escape(s.id)}" id="story-node-${escape(s.id)}" class="story-node ${s.id===plan.focus?'story-focus':''}"><header><span class="statement-counter" lang="${lang}">${t.pointPrefix}${nodes.indexOf(s)+1}${s.id===plan.focus?t.focusSuffix:''}</span>${s.label?`<${publication?(s.id===plan.focus?'h1':'h2'):'h3'} data-story-label>${escape(s.label)}</${publication?(s.id===plan.focus?'h1':'h2'):'h3'}>`:publication&&s.id===plan.focus?`<h1 data-story-fallback-title>${escape(plan.task.purpose)}</h1>`:''}</header><p data-story-statement="${escape(s.id)}" data-source="${escape(s.source)}">${escape(s.text)}</p>${qualifications(s.id)}${renderResources(plan,'statement',s.id,context)}${publication&&s.id===plan.focus?`<section class="story-next-step" data-semantic-owner="task" data-semantic-owner-id="${escape(plan.task.id)}">${renderResources(plan,'task',plan.task.id,context)}</section>`:''}<a class="story-source-link" href="${escape(plan.sources.find(source=>source.id===s.source).url)}" data-statement-source="${escape(s.id)}" target="_blank" rel="noreferrer"><span lang="${lang}">${t.sourceLabel(plan.sources.findIndex(source=>source.id===s.source)+1,'').replace(/ · $/,'')}</span> ↗</a>${outgoing(s.id)}${evidence.filter(p=>inlineParent(p)===s.id).map(factSection).join('')}</article>`;
  const factSection=p=>`<section class="story-data" data-story-evidence="${escape(p.collection.id)}" id="story-data-${escape(p.collection.id)}"><header><p class="eyebrow" lang="${lang}">${t.verifiableFacts}</p><h3 data-evidence-label>${escape(p.collection.label)}</h3></header>${qualifications(p.collection.id)}${outgoing(p.collection.id)}<details class="story-data-details" ${policy==='analytical'||(publication&&p.records.length<=6&&(!inlineParent(p)||inlineParent(p)===plan.focus||p.fields.length>1))?'open':''}><summary lang="${lang}">${t.showRecordsBefore}<span data-evidence-count>${p.records.length}</span>${t.showRecordsAfter}</summary>${render(p,policy,true,context)}</details></section>`;
  const facts=evidence.filter(p=>!inlineParent(p)).map(factSection).join('');
  const edges=`<section class="story-relationships"><h3 lang="${lang}">${t.howConnects}</h3><ul>${plan.relations.map(relationRow).join('')}</ul></section>`;
   const contract=obligations(plan),metadata={...(contract.syntaxVersion?{syntaxVersion:contract.syntaxVersion}:{}),model:plan.model,task:contract.task,query:plan.query,sources:plan.sources};
  return `<section class="projection discourse ${policy}${publication?' publication':''}" data-policy="${policy}"><header class="result-heading ${publication?'publication-task':''}" data-semantic-owner="task" data-semantic-owner-id="${escape(plan.task.id)}" data-story-task="${escape(plan.task.id)}" id="story-task-${escape(plan.task.id)}"><div><p class="eyebrow">UNDERSTAND</p><${taskHeading} data-story-purpose>${escape(plan.task.purpose)}</${taskHeading}>${publication?'':renderResources(plan,'task',plan.task.id,context)}${qualifications(plan.task.id)}${outgoing(plan.task.id)}</div></header>${policy==='analytical'?edges:''}<div class="story-statements">${nodes.map(statement).join('')}</div>${facts}${publication?`<details class="story-relation-details" lang="${lang}"><summary>${t.howStatementsConnect}</summary>${edges}</details>`:''}${publication?`<details class="story-source-details" lang="${lang}"><summary>${t.sourcesScope}</summary>`:''}<section class="story-sources" lang="${lang}"><h3>${t.backToSources}</h3><ol>${plan.sources.map((source,i)=>`<li data-story-source="${escape(source.id)}"><a href="${escape(source.url)}" target="_blank" rel="noreferrer">${t.sourceLabel(i+1,escape(new URL(source.url).hostname))}</a><p>${escape(source.scope)}</p><code>${escape(source.sha256)}</code></li>`).join('')}</ol></section>${publication?'</details>':''}<details class="evidence" lang="${lang}"><summary>${t.checkTaskSources}</summary><pre data-story-contract>${escape(JSON.stringify(metadata))}</pre></details></section>`;
}
export function observeDiscourse(root,context={}){
  const t=uiText(context.language),rel=relationLabels(context.language),contexts=discourseContexts(context.language);
  for(const el of root.querySelectorAll('[data-story-statement],[data-story-label]'))assertContentReachable(el);
  const metadata=JSON.parse(root.querySelector('[data-story-contract]').textContent),nodes=[...root.querySelectorAll('[data-story-statement]')],byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const task=root.querySelector('[data-story-task]');if(task?.dataset.storyTask!==metadata.task.id||task.querySelector('[data-story-purpose]')?.textContent!==metadata.task.purpose)throw Error('Visible task purpose mismatch');
  const statements=nodes.map(node=>({id:node.dataset.storyStatement,text:node.textContent,source:node.dataset.source,...(node.closest('article').querySelector('[data-story-label]')?{label:node.closest('article').querySelector('[data-story-label]').textContent}:{})}));
  const numbers=nodes.map(node=>new RegExp('^'+t.pointPrefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(\\d+)').exec(node.closest('article').querySelector('header span')?.textContent??'')?.[1]);
  if(numbers.some(n=>!n)||new Set(numbers).size!==numbers.length)throw Error('Ambiguous visible statement labels');
  const endpoints=new Map(statements.map((s,i)=>['#story-node-'+s.id,{id:s.id,name:s.label??t.pointPrefix+numbers[i]}]));
  endpoints.set('#story-task-'+metadata.task.id,{id:metadata.task.id,name:task.querySelector('[data-story-purpose]').textContent});
  const evidence=[...root.querySelectorAll('[data-story-evidence]')].map(section=>{
    const projection=section.querySelector('.projection'),facts=observe(projection,context),id=section.dataset.storyEvidence,label=section.querySelector('[data-evidence-label]')?.textContent;
    if(id!==facts.collection.id||label!==facts.collection.label||Number(section.querySelector('[data-evidence-count]')?.textContent)!==(facts.recordOrder??facts.recordSet).length)throw Error('Wrong visible evidence identity or count');
    if(endpoints.has('#story-data-'+id))throw Error('Duplicate evidence identity');endpoints.set('#story-data-'+id,{id,name:label});return facts;
  }).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'));
  const follow=a=>{const target=endpoints.get(a?.getAttribute('href'));if(!target||a.textContent!==target.name)throw Error('Visible relation endpoint mismatch');return target.id;};
  const relations=[...root.querySelectorAll('[data-story-relation]')].map(row=>{
    const type=row.dataset.relationType;if(row.querySelector('[data-relation-label]')?.textContent!==rel[type])throw Error('Visible relation type mismatch');
    return {id:row.dataset.storyRelation,type,from:follow(row.querySelector('[data-end=from]')),to:follow(row.querySelector('[data-end=to]'))};
  });
  for(const context of contexts){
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
   return {...(metadata.syntaxVersion?{syntaxVersion:metadata.syntaxVersion}:{}),...observeResources(root,context),model:metadata.model,task:metadata.task,query:metadata.query,sources:byId(metadata.sources),focus:root.querySelector('.story-focus [data-story-statement]')?.dataset.storyStatement,statements:byId(statements),relations:byId(relations),...(evidence.length?{evidence}:{})};
}
export function verifyDiscourse(plan,root,context={}){try{return verify(obligations(plan),observeDiscourse(root,context));}catch(error){return {ok:false,errors:[{path:'discourse',message:error.message}]};}}
