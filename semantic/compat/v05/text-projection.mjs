// Another output adapter over the same plan. No HTML, DOM or domain vocabulary.
import {referenceLabel} from './core.mjs';
import {formatInstant,validInstant} from './temporal.mjs';
const md=value=>String(value).replace(/([\\`*_{}\[\]<>#+!|])/g,'\\$1').replace(/\r?\n/g,'  \n');
export function renderText(plan,format='text'){
  if(!['text','markdown'].includes(format))throw Error('Unknown text projection');
  const markdown=format==='markdown',escape=markdown?md:String;
  const title=(text,level=1)=>markdown?'#'.repeat(level)+' '+escape(text):escape(text);
  const lines=[title(plan.task.purpose),plan.collection.label+' · '+plan.records.length+' / '+plan.collection.total,''];
  lines.push('范围：'+escape(plan.collection.coverage.description),'完整性：'+plan.collection.coverage.kind+'；截至 '+plan.collection.coverage.asOf,'顺序：'+escape(plan.collection.order.meaning),'');
  for(const s of plan.statements)lines.push(escape(s.text)+' ['+s.id+'; '+s.source+']');
  for(const r of plan.relations)lines.push(escape(r.from+' — '+r.type+' → '+r.to));
  lines.push('');
  for(const record of plan.records){
    lines.push(title(record.id,2));
    for(const field of plan.fields){
      const value=record.values[field.id];
      const fact=value===null?'未知':field.type==='reference'?referenceLabel(plan,field,value)+' ['+field.collection+'/'+value+']':field.type==='instant'&&validInstant(value)?formatInstant(value)+' ['+value+']':String(value);
      lines.push('- '+escape(field.label+(field.unit?'（'+field.unit+'）':'')+' ['+field.id+']: '+fact));
    }
    lines.push('');
  }
  if(!plan.records.length)lines.push('没有匹配记录；不据此推断来源中不存在相关对象。','');
  lines.push(title('来源',2));
  for(const source of plan.sources)lines.push('- '+escape(source.id+': '+source.scope),markdown?'['+escape(source.id)+'](<'+new URL(source.url).href+'>)':source.url,'SHA-256: '+source.sha256);
  return lines.join('\n')+'\n';
}
