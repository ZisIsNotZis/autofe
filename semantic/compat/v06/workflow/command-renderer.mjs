import {escape} from '../projection.mjs';
import {eligibleCandidates} from './rules.mjs';
import {renderInstantInput} from './instant-input.mjs';
// Generic presentation adapter: no equipment, actor, state or domain command names.
const e=escape;
export function renderCommand(model,commandId,values={},binding={}){
  const command=model.commands.find(c=>c.id===commandId);if(!command)return '';
  const boundValid=Object.entries(binding).every(([id,value])=>command.input.some(f=>f.id===id&&f.type==='reference'&&f.candidates.includes(value)));
  const executable=command.availability.allowed&&boundValid;
  const input=f=>{
    const value=values[f.id]??'',common=`name="${e(f.id)}" id="input-${e(f.id)}" ${f.required?'required':''}`;
    if(f.type==='reference'){
      const collection=model.knowledge.collections.find(c=>c.id===f.collection);
      if(Object.hasOwn(binding,f.id)){
        const id=binding[f.id],record=collection.records.find(r=>r.id===id);
        const relationship=model.relationships?.find(r=>r.subject.collection===collection.id&&r.subject.record===id);
        const label=record?.label??relationship?.subject.label??(record?Object.values(record.values).filter(v=>v!==null&&v!=='').slice(0,2).join(' · '):id);
        return `<input type="hidden" name="${e(f.id)}" value="${e(id)}"><div class="bound-object" data-bound="${e(f.id)}">${e(label)}</div>`;
      }
      const eligible=eligibleCandidates(model,command,f,{...values,...binding});
      return `<select ${common}><option value="">选择${e(f.label)}</option>${f.candidates.map(id=>{
        const record=collection.records.find(r=>r.id===id),parts=Object.values(record.values).filter(v=>v!==null&&v!=='').slice(0,3);
        const reasons=(command.constraints??[]).filter(r=>r.field===f.id).map(r=>r.message).join('；');
        return `<option value="${e(id)}" ${value===id?'selected':''} ${eligible.includes(id)?'':`disabled title="${e(reasons)}"`}>${e(record.label??parts.join(' · '))}${eligible.includes(id)?'':'（不满足条件）'}</option>`;
      }).join('')}</select>`;
    }
    if(f.type==='date')return `<input ${common} type="date" value="${e(value)}" min="${f.notBefore}" max="${f.notAfter}"><small>${f.notBefore} — ${f.notAfter}</small>`;
    if(f.type==='instant')return renderInstantInput(f,value);
    return `<textarea ${common} rows="3">${e(value)}</textarea><small>${f.minLength}–${f.maxLength} 字</small>`;
  };
  return `<form id="command-form" data-command="${e(command.id)}" data-executable="${executable}"><header><span class="eyebrow">当前任务</span><h2 id="command-title">${e(command.purpose)}</h2></header><p class="availability ${executable?'available':''}" data-availability>${e(boundValid?command.availability.reason:'当前对象的状态已变化，此操作已不适用。请核对最新信息。')}</p><fieldset ${executable?'':'disabled'}>${command.input.map(f=>`<div class="business-input" data-input="${e(f.id)}"><label ${Object.hasOwn(binding,f.id)?'':`for="input-${e(f.id)}"`}>${e(f.label)}${f.required&&!Object.hasOwn(binding,f.id)?' <span>必填</span>':''}</label>${input(f)}<p class="field-error" id="error-${e(f.id)}" role="status"></p></div>`).join('')}<p class="outcome">完成后：${e(command.outcome.description)}</p><button type="submit" class="commit">${e(command.purpose)}</button></fieldset></form>`;
}
