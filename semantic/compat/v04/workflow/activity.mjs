// Presentation policy over business relationships. No domain status/role/command IDs.
import {canonical} from '../core.mjs';
import {escape,display} from '../projection.mjs';
import {validateModel} from './contract.mjs';
const e=escape;
const key=s=>s.collection+':'+s.record;
export function planActivity(model){
  const verdict=validateModel(model);if(!verdict.ok)throw Error('Invalid activity model: '+canonical(verdict.errors));
  const groups=[
    {id:'responsibilities',label:'我正在负责',description:'先照看当前承担的责任，留意履行期限。',items:[]},
    {id:'to-decide',label:'待我处理',description:'这些请求在等待你的决定。',items:[]},
    {id:'declined',label:'需要留意的处理结果',description:'结果和原因在这里，不必从历史记录中寻找。',items:[]},
    {id:'awaiting',label:'等待回复',description:'已经提交，暂时不需要重复操作。',items:[]},
  ];
  const usedCommands=new Set(),subjects=new Set();
  for(const relation of model.relationships??[]){
    let group;
    if(relation.kind==='responsibility'&&relation.owner.id===model.actor.id)group=groups[0];
    if(relation.kind==='request')group=relation.respondents.some(a=>a.id===model.actor.id)?groups[1]:relation.requester.id===model.actor.id?groups[3]:null;
    if(relation.kind==='decision'&&relation.recipient.id===model.actor.id&&relation.outcome==='declined')group=groups[2];
    if(!group)continue;
    const collection=model.knowledge.collections.find(c=>c.id===relation.subject.collection);
    const record=collection.records.find(r=>r.id===relation.subject.record);
    const fields=model.knowledge.concepts.find(c=>c.id===collection.concept).properties;
    const actions=[];
    for(const command of model.commands.filter(c=>c.availability.allowed)){
      const targets=command.input.filter(f=>f.type==='reference'&&f.collection===collection.id);
      // Multiple semantic reference roles are ambiguous: do not bind by guessing.
      if(targets.length===1&&targets[0].candidates.includes(record.id)){
        actions.push({commandId:command.id,purpose:command.purpose,binding:{[targets[0].id]:record.id}});usedCommands.add(command.id);
      }
    }
    subjects.add(key(relation.subject));group.items.push({relation,record,fields,actions});
  }
  for(const group of groups)group.items.sort((a,b)=>{
    const r=a.relation,s=b.relation;
    const x=r.due??r.requestedAt??r.decidedAt,y=s.due??s.requestedAt??s.decidedAt;
    return (x<y?-1:x>y?1:0)*(group.id==='declined'?-1:1)||r.id.localeCompare(s.id);
  });
  return {groups:groups.filter(g=>g.items.length),globalCommands:model.commands.filter(c=>c.availability.allowed&&!usedCommands.has(c.id)),subjects:[...subjects]};
}
function deadline(value,now){
  const parts=new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  const difference=Math.round((Date.parse(value+'T00:00:00Z')-Date.parse(p.year+'-'+p.month+'-'+p.day+'T00:00:00Z'))/86400000);
  return {label:difference<0?'已超过约定日期 '+Math.abs(difference)+' 天':difference===0?'今天到期':'还有 '+difference+' 天',overdue:difference<0,date:value};
}
export function renderActivity(model,policy='reading'){
  if(!['reading','analytical'].includes(policy))throw Error('Unknown activity presentation');
  const plan=planActivity(model),now=model.knowledge.sources[0].retrievedAt;
  return plan.groups.map(group=>`<section class="activity-group group-${group.id}" id="group-${group.id}" data-group="${group.id}"><header class="group-header"><div><h2>${group.label}<span>${group.items.length}</span></h2><p>${group.description}</p></div></header><div class="activity-items ${policy}">${group.items.map(item=>{
    const {relation:r,record,fields,actions}=item,when=r.kind==='responsibility'?deadline(r.due,now):null;
    const title=r.subject.label;
    return `<article class="activity-card kind-${r.kind}" data-relationship="${e(r.id)}" data-subject="${e(key(r.subject))}"><div class="activity-main"><div class="object-heading"><span class="object-mark" aria-hidden="true">${r.kind==='responsibility'?'↗':r.kind==='decision'?'!':'↔'}</span><div><p class="object-kicker">${r.kind==='responsibility'?'当前责任 · 需要按期履行':r.kind==='decision'?'未获接受':group.id==='to-decide'?'等待你的决定':'已提出 · 等待回复'}</p><h3 data-subject-label>${e(title)}</h3></div></div>${when?`<p class="due ${when.overdue?'overdue':''}"><span>${when.label}</span>约定日期 <time data-due>${e(r.due)}</time></p>`:''}<p class="relationship-description" data-description>${e(r.description)}</p>${r.kind==='request'?`<p class="participants">${group.id==='to-decide'?'提出人：'+e(r.requester.label):'等待 '+e(r.respondents.map(a=>a.label).join('、'))+' 回复'}</p>`:''}${r.kind==='decision'?`<blockquote class="decision-reason" data-reason>${e(r.reason)}</blockquote>`:''}</div><div class="activity-bottom"><details class="object-details"><summary>查看完整信息</summary><dl>${fields.map(f=>`<div><dt>${e(f.label)}${f.unit?' · '+e(f.unit):''}</dt><dd data-fact="${e(f.id)}" data-type="${f.type}" data-null="${record.values[f.id]===null}">${e(display(record.values[f.id]))}</dd></div>`).join('')}</dl></details><div class="object-actions">${actions.map(a=>`<button data-operation="${e(a.commandId)}" data-binding="${e(JSON.stringify(a.binding))}">${e(a.purpose)} <span aria-hidden="true">→</span></button>`).join('')}</div></div></article>`;
  }).join('')}</div></section>`).join('')||'<section class="activity-empty"><span aria-hidden="true">✓</span><h2>当前没有需要留意的事项</h2><p>新的责任、请求和处理结果出现后，会在这里更新。</p></section>';
}
export function verifyActivity(model,root){
  const expected=planActivity(model).groups.flatMap(g=>g.items),observed=[...root.querySelectorAll('[data-relationship]')];
  const errors=[];if(observed.length!==expected.length)errors.push('relationship count');
  expected.forEach((item,i)=>{
    const el=observed[i],r=item.relation;if(!el||el.dataset.relationship!==r.id||el.dataset.subject!==key(r.subject)){errors.push('subject/order '+r.id);return;}
    if(el.querySelector('[data-description]')?.textContent!==r.description)errors.push('description '+r.id);
    if(el.querySelector('[data-subject-label]')?.textContent!==r.subject.label)errors.push('subject name '+r.id);
    if(r.kind==='responsibility'&&el.querySelector('[data-due]')?.textContent!==r.due)errors.push('deadline '+r.id);
    if(r.kind==='decision'&&el.querySelector('[data-reason]')?.textContent!==r.reason)errors.push('decision '+r.id);
    const facts=[...el.querySelectorAll('[data-fact]')].map(f=>({property:f.dataset.fact,value:f.dataset.null==='true'&&f.textContent==='未知'?null:f.dataset.type==='number'?Number(f.textContent):f.textContent}));
    if(canonical(facts)!==canonical(item.fields.map(f=>({property:f.id,value:item.record.values[f.id]}))))errors.push('fact ownership '+r.id);
    const actions=[...el.querySelectorAll('[data-operation]')].map(a=>({commandId:a.dataset.operation,binding:JSON.parse(a.dataset.binding)}));
    if(canonical(actions)!==canonical(item.actions.map(a=>({commandId:a.commandId,binding:a.binding}))))errors.push('action target '+r.id);
  });
  return {ok:!errors.length,errors};
}
