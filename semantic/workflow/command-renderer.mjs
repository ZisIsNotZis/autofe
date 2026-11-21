import {escape} from '../projection.mjs';
import {eligibleCandidates} from './rules.mjs';
import {renderInstantInput} from './instant-input.mjs';
// Generic presentation adapter: no equipment, actor, state or domain command names.
const e=escape;
// Only the DOM adapter parses native control strings. The protocol stays typed.
export function readCommandInputs(form,command){
  const entries=Object.fromEntries(new FormData(form));
  for(const f of command.input){
    // Disabled options are omitted by FormData. Keep the selected identity so
    // a now-ineligible choice produces an error instead of silently vanishing.
    const control=form.elements.namedItem(f.id);if(control&&f.type==='reference')entries[f.id]=control.value;
    const raw=entries[f.id];
    if(f.type==='boolean'&&['true','false'].includes(raw))entries[f.id]=raw==='true';
    if(f.type==='number'&&typeof raw==='string'&&raw.trim()!==''&&Number.isFinite(Number(raw)))entries[f.id]=Number(raw);
  }
  return entries;
}
export function renderCommand(model,commandId,values={},binding={}, {idPrefix=''}={}){
  const command=model.commands.find(c=>c.id===commandId);if(!command)return '';
  const boundValid=Object.entries(binding).every(([id,value])=>command.input.some(f=>f.id===id&&f.type==='reference'&&f.candidates.includes(value)));
  const executable=command.availability.allowed&&boundValid;
  const input=f=>{
    const value=values[f.id]??'',common=`name="${e(f.id)}" id="${e(idPrefix)}input-${e(f.id)}" ${f.required?'required':''}`;
    if(f.type==='reference'){
      const collection=model.knowledge.collections.find(c=>c.id===f.collection);
      const name=(record,count=3)=>record?.label??(record?Object.values(record.values).filter(v=>v!==null&&v!=='').slice(0,count).join(' · '):'');
      const distinguish=(record,label)=>record&&f.candidates.some(id=>id!==record.id&&name(collection.records.find(r=>r.id===id))===label)?label+' · '+record.id:label;
      if(Object.hasOwn(binding,f.id)){
        const id=binding[f.id],record=collection.records.find(r=>r.id===id);
        const relationship=model.relationships?.find(r=>r.subject.collection===collection.id&&r.subject.record===id);
        const label=record?.label??relationship?.subject.label??(record?Object.values(record.values).filter(v=>v!==null&&v!=='').slice(0,2).join(' · '):id);
        return `<input type="hidden" name="${e(f.id)}" value="${e(id)}"><div class="bound-object" data-bound="${e(f.id)}">${e(distinguish(record,label))}</div>`;
      }
      const eligible=eligibleCandidates(model,command,f,{...values,...binding});
      const paths=p=>['all','any'].includes(p.op)?p.args.flatMap(paths):p.op==='not'?paths(p.arg):[p.left,p.right].filter(n=>n.input===f.id&&n.property).map(n=>n.property);
      const properties=[...new Set((command.constraints??[]).flatMap(r=>paths(r.predicate)))];
      const details=record=>properties.map(id=>{const property=model.knowledge.concepts.find(c=>c.id===collection.concept).properties.find(p=>p.id===id),v=record.values[id];return property.label+'：'+(v===null?'未知':v===true?'是':v===false?'否':v)+(property.unit??'');}).join(' · ');
      return `<select ${common}><option value="">选择${e(f.label)}</option>${f.candidates.map(id=>{
        const record=collection.records.find(r=>r.id===id);
        const reasons=(command.constraints??[]).filter(r=>r.field===f.id).map(r=>r.message).join('；');
        return `<option value="${e(id)}" ${value===id?'selected':''} ${eligible.includes(id)?'':`disabled title="${e(reasons)}"`}>${e(distinguish(record,name(record)))}${properties.length?' · '+e(details(record)):''}${eligible.includes(id)?'':'（条件未满足或无法确认）'}</option>`;
      }).join('')}</select>`;
    }
    if(f.type==='date')return `<input ${common} type="date" value="${e(value)}" min="${f.notBefore}" max="${f.notAfter}"><small>${f.notBefore} — ${f.notAfter}</small>`;
    if(f.type==='instant')return renderInstantInput(f,value,{idPrefix});
    if(f.type==='number')return `<input ${common} type="number" value="${e(value)}" min="${f.min}" max="${f.max}" step="${f.integer?'1':'any'}"><small>${f.min}–${f.max}${f.unit?' '+e(f.unit):''}${f.integer?'，整数':''}</small>`;
    if(f.type==='boolean')return `<select ${common}><option value="">请选择</option><option value="true" ${value===true?'selected':''}>是</option><option value="false" ${value===false?'selected':''}>否</option></select>`;
    return `<textarea ${common} rows="3">${e(value)}</textarea><small>${f.minLength}–${f.maxLength} 字</small>`;
  };
  return `<form id="${e(idPrefix)}command-form" data-command="${e(command.id)}" data-executable="${executable}"><header><span class="eyebrow">当前任务</span><h2 id="${e(idPrefix)}command-title">${e(command.purpose)}</h2></header><p class="availability ${executable?'available':''}" data-availability>${e(boundValid?command.availability.reason:'当前对象的状态已变化，此操作已不适用。请核对最新信息。')}</p><fieldset ${executable?'':'disabled'}>${command.input.map(f=>`<div class="business-input" data-input="${e(f.id)}"><label ${Object.hasOwn(binding,f.id)?'':`for="${e(idPrefix)}input-${e(f.id)}"`}>${e(f.label)}${f.required&&!Object.hasOwn(binding,f.id)?' <span>必填</span>':''}</label>${input(f)}<p class="field-error" id="${e(idPrefix)}error-${e(f.id)}" role="status"></p></div>`).join('')}<p class="outcome">完成后：${e(command.outcome.description)}</p><button type="submit" class="commit">${e(command.purpose)}</button></fieldset></form>`;
}
