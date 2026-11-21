// Personal acknowledgement affects attention, never business facts or completion.
import {canonical} from '../core.mjs';
export const acknowledgementKey=relation=>canonical(relation);
export function canAcknowledge(model,relation){return relation.kind==='decision'&&relation.outcome==='declined'&&relation.recipient.id===model.actor.id;}
export function attentionScope(model){return 'autofe:attention:1:'+encodeURIComponent(model.knowledge.id)+':'+encodeURIComponent(model.actor.id);}
export function readAttention(model,storage){
  try{const data=JSON.parse(storage.getItem(attentionScope(model))??'[]');return new Set(Array.isArray(data)?data.filter(x=>typeof x==='string'):[]);}catch{return new Set();}
}
export function writeAttention(model,acknowledged,storage){storage.setItem(attentionScope(model),JSON.stringify([...acknowledged]));}
export function visibleRelations(model,acknowledged=new Set()){
  return (model.relationships??[]).filter(r=>!canAcknowledge(model,r)||!acknowledged.has(acknowledgementKey(r)));
}
