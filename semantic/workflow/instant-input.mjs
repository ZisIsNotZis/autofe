import {validInstant} from '../temporal.mjs';
import {escape} from '../projection.mjs';
const e=escape;
export function offsetText(minutes){const n=Math.abs(minutes);return (minutes<0?'-':'+')+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
export function instantOffset(value,fallback=-new Date().getTimezoneOffset()){
  const m=typeof value==='string'&&/(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  return !m?fallback:m[1]==='Z'?0:(m[2]==='-'?-1:1)*(+m[3]*60 + +m[4]);
}
export function localAtOffset(instant,minutes){return validInstant(instant)?new Date(Date.parse(instant)+minutes*60000).toISOString().slice(0,-1).replace(/\.000$/,''):'';}
export function instantFromLocal(local,minutes){
  if(typeof local!=='string'||!Number.isInteger(minutes)||Math.abs(minutes)>1439)return '';
  const full=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)?local+':00':local;
  const result=full+offsetText(minutes);return validInstant(result)?result:'';
}
export function renderInstantInput(field,value='',{idPrefix=''}={}){
  const offset=instantOffset(value),offsets=[...new Set([...Array.from({length:105},(_,i)=>-720+i*15),offset])].sort((a,b)=>a-b);
  return `<div class="instant-editor" data-instant="${e(field.id)}" data-not-before="${e(field.notBefore)}" data-not-after="${e(field.notAfter)}"><input type="hidden" name="${e(field.id)}" value="${e(value)}"><input id="${e(idPrefix)}input-${e(field.id)}" type="datetime-local" step="any" ${field.required?'required':''} value="${e(localAtOffset(value,offset))}" min="${e(localAtOffset(field.notBefore,offset))}" max="${e(localAtOffset(field.notAfter,offset))}" data-instant-local><label class="instant-offset">UTC 时差<select data-instant-offset aria-label="${e(field.label)}的 UTC 时差">${offsets.map(n=>`<option value="${n}" ${n===offset?'selected':''}>UTC${offsetText(n)}</option>`).join('')}</select></label></div><small>按所选 UTC 时差填写；切换时差会保留同一时刻。</small>`;
}
// A fixed explicit offset has no daylight-saving gap or repeated local time.
// Changing it changes the view of an existing instant, not its business value.
export function syncInstantInput(target){
  const root=target.closest('[data-instant]');if(!root)return;
  const local=root.querySelector('[data-instant-local]'),zone=root.querySelector('[data-instant-offset]'),hidden=root.querySelector('input[type=hidden]'),offset=Number(zone.value);
  local.min=localAtOffset(root.dataset.notBefore,offset);local.max=localAtOffset(root.dataset.notAfter,offset);
  if(target===zone&&hidden.value){local.value=localAtOffset(hidden.value,offset);}else hidden.value=instantFromLocal(local.value,offset);
}
