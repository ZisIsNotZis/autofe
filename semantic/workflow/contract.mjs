// Business command contract; transport and presentation are intentionally absent.
import {validate as validateKnowledge,canonical} from '../core.mjs';
import {validDeadline,validInstant} from '../temporal.mjs';
import {validateConstraints,evaluatePredicate} from './rules.mjs';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
export function validateModel(model){
  const errors=[];
  const fail=(path,message)=>errors.push({path,message});
  const shape=(value,path,keys)=>{
    if(!object(value)){fail(path,'expected object');return false;}
    for(const k of keys)if(!Object.hasOwn(value,k))fail(path+'.'+k,'required');
    for(const k of Object.keys(value))if(!keys.includes(k))fail(path+'.'+k,'unknown key');
    return true;
  };
  try{
    if(!shape(model,'$',['version','knowledge','actor','revision','commands',...(['0.4','0.5','0.6'].includes(model.version)?['relationships']:[])]))return {ok:false,errors};
    if(!['0.3','0.4','0.5','0.6'].includes(model.version))fail('version','unsupported runtime model');
    const base=validateKnowledge(model.knowledge);for(const e of base.errors)fail('knowledge.'+e.path,e.message);
    if(shape(model.actor,'actor',['id','label']))for(const k of ['id','label'])if(typeof model.actor[k]!=='string'||!model.actor[k].trim())fail('actor.'+k,'nonempty text required');
    if(!Number.isSafeInteger(model.revision)||model.revision<0)fail('revision','nonnegative revision required');
    if(!Array.isArray(model.commands))fail('commands','array required');
    const ids=new Set();
    for(const [i,c]of model.commands.entries()){
      const p='commands['+i+']';if(!shape(c,p,['id','purpose','input','availability','outcome',...(['0.5','0.6'].includes(model.version)?['constraints']:[])]))continue;
      if(typeof c.id!=='string'||!/^[a-z][a-z0-9-]*$/.test(c.id)||ids.has(c.id))fail(p+'.id','unique stable operation identifier required');ids.add(c.id);
      if(typeof c.purpose!=='string'||!c.purpose.trim())fail(p+'.purpose','purpose required');
      if(shape(c.availability,p+'.availability',['allowed','reason'])){if(typeof c.availability.allowed!=='boolean')fail(p+'.availability.allowed','boolean required');if(typeof c.availability.reason!=='string'||!c.availability.reason.trim())fail(p+'.availability.reason','explanation required');}
      if(shape(c.outcome,p+'.outcome',['code','description']))for(const k of ['code','description'])if(typeof c.outcome[k]!=='string'||!c.outcome[k].trim())fail(p+'.outcome.'+k,'nonempty outcome required');
      if(!Array.isArray(c.input)){fail(p+'.input','array required');continue;}
      const fields=new Set();
      for(const [j,f]of c.input.entries()){
        const q=p+'.input['+j+']',extra=f?.type==='text'?['minLength','maxLength']:['date','instant'].includes(f?.type)?['notBefore','notAfter']:f?.type==='reference'?['collection','candidates']:f?.type==='number'?['min','max','integer',...(Object.hasOwn(f,'unit')?['unit']:[])]:[];
        if(!shape(f,q,['id','label','type','required',...extra]))continue;
        if(typeof f.id!=='string'||!/^[a-z][a-z0-9-]*$/.test(f.id)||fields.has(f.id))fail(q+'.id','unique input identifier required');fields.add(f.id);
        if(typeof f.label!=='string'||!f.label.trim())fail(q+'.label','label required');
        if(typeof f.required!=='boolean')fail(q+'.required','boolean required');
        if(!['text','date','reference',...(['0.5','0.6'].includes(model.version)?['instant']:[]),...(model.version==='0.6'?['number','boolean']:[])].includes(f.type))fail(q+'.type','unsupported business input type');
        if(f.type==='number'&&(!Number.isFinite(f.min)||!Number.isFinite(f.max)||f.min>f.max||typeof f.integer!=='boolean'||(f.integer&&(!Number.isSafeInteger(f.min)||!Number.isSafeInteger(f.max)))||('unit' in f&&(typeof f.unit!=='string'||!f.unit.trim()))))fail(q,'invalid numeric range or unit');
        if(f.type==='text'&&(!Number.isSafeInteger(f.minLength)||!Number.isSafeInteger(f.maxLength)||f.minLength<0||f.maxLength<f.minLength))fail(q,'invalid length range');
        if(f.type==='date'&&(!date(f.notBefore)||!date(f.notAfter)||f.notBefore>f.notAfter))fail(q,'invalid date range');
        if(f.type==='instant'&&(!validInstant(f.notBefore)||!validInstant(f.notAfter)||Date.parse(f.notBefore)>Date.parse(f.notAfter)))fail(q,'invalid instant range');
        if(f.type==='reference'){
          const collection=model.knowledge.collections.find(c=>c.id===f.collection);
          if(!collection||!Array.isArray(f.candidates)||new Set(f.candidates).size!==f.candidates.length||f.candidates.some(id=>!collection.records.some(r=>r.id===id)))fail(q,'unresolved candidate identity');
          if(['0.5','0.6'].includes(model.version)&&collection&&Array.isArray(f.candidates)&&f.candidates.some(id=>!collection.records.find(r=>r.id===id)?.label?.trim()))fail(q,'explicit candidate labels required');
        }
      }
      if(['0.5','0.6'].includes(model.version))for(const message of validateConstraints(model.knowledge,c,{literals:model.version==='0.6'}))fail(p+'.constraints',message);
    }
    if(['0.4','0.5','0.6'].includes(model.version)){
      if(!Array.isArray(model.relationships))fail('relationships','array required');
      const relationIds=new Set();
      const person=(p,name)=>{if(shape(p,name,['id','label']))for(const k of ['id','label'])if(typeof p[k]!=='string'||!p[k].trim())fail(name+'.'+k,'person identity required');};
      for(const [i,r]of model.relationships.entries()){
        const p='relationships['+i+']';
        const extra=r?.kind==='responsibility'?['owner','due']:r?.kind==='request'?['requester','respondents','requestedAt']:r?.kind==='decision'?['recipient','outcome','reason','decidedAt']:[];
        if(!shape(r,p,['id','kind','subject','description',...extra]))continue;
        if(typeof r.id!=='string'||!r.id.trim()||relationIds.has(r.id))fail(p+'.id','unique relationship identity required');relationIds.add(r.id);
        if(!['responsibility','request','decision'].includes(r.kind))fail(p+'.kind','unsupported business relationship');
        if(typeof r.description!=='string'||!r.description.trim())fail(p+'.description','description required');
        if(shape(r.subject,p+'.subject',['collection','record','label'])){const c=model.knowledge.collections.find(c=>c.id===r.subject.collection);if(!c?.records.some(x=>x.id===r.subject.record))fail(p+'.subject','unresolved subject identity');if(typeof r.subject.label!=='string'||!r.subject.label.trim())fail(p+'.subject.label','subject name required');}
        if(r.kind==='responsibility'){person(r.owner,p+'.owner');if(['0.5','0.6'].includes(model.version)?!validDeadline(r.due):!date(r.due))fail(p+'.due','valid typed fulfillment deadline required');}
        if(r.kind==='request'){
          person(r.requester,p+'.requester');if(!Array.isArray(r.respondents)||!r.respondents.length)fail(p+'.respondents','respondents required');
          else {r.respondents.forEach((a,j)=>person(a,p+'.respondents['+j+']'));if(new Set(r.respondents.map(a=>a.id)).size!==r.respondents.length)fail(p+'.respondents','duplicate respondent');}
          if(['0.5','0.6'].includes(model.version)?!validInstant(r.requestedAt):typeof r.requestedAt!=='string'||!Number.isFinite(Date.parse(r.requestedAt)))fail(p+'.requestedAt','request time required');
        }
        if(r.kind==='decision'){
          person(r.recipient,p+'.recipient');if(!['accepted','declined'].includes(r.outcome))fail(p+'.outcome','decision outcome required');
          if(typeof r.reason!=='string'||!r.reason.trim())fail(p+'.reason','decision reason required');
          if(['0.5','0.6'].includes(model.version)?!validInstant(r.decidedAt):typeof r.decidedAt!=='string'||!Number.isFinite(Date.parse(r.decidedAt)))fail(p+'.decidedAt','decision time required');
        }
      }
    }
  }catch{fail('$','malformed command model');}
  return {ok:!errors.length,errors};
}
export function validateInputs(model,commandId,inputs){
  const modelCheck=validateModel(model);if(!modelCheck.ok)return {ok:false,errors:[{path:'model',message:'业务模型不合法，不能核对输入。'}]};
  const errors=[],command=model.commands.find(c=>c.id===commandId);
  if(!command)return {ok:false,errors:[{path:'commandId',message:'未知业务操作'}]};
  if(!command.availability.allowed)return {ok:false,errors:[{path:'commandId',message:command.availability.reason}]};
  if(!object(inputs))return {ok:false,errors:[{path:'inputs',message:'输入必须是对象'}]};
  const normalized={};
  for(const key of Object.keys(inputs))if(!command.input.some(f=>f.id===key))errors.push({path:key,message:'未声明的业务输入'});
  for(const f of command.input){
    const raw=inputs[f.id];
    if(raw===undefined||raw===''){if(f.required)errors.push({path:f.id,message:'请提供'+f.label});continue;}
    if(f.type==='number'||f.type==='boolean'){
      if(f.type==='number'?(typeof raw!=='number'||!Number.isFinite(raw)||raw<f.min||raw>f.max||(f.integer&&!Number.isSafeInteger(raw))):typeof raw!=='boolean'){errors.push({path:f.id,message:f.type==='boolean'?'请明确回答'+f.label+'：是或否。':f.label+'须为 '+f.min+'–'+f.max+(f.unit?' '+f.unit:'')+' 的'+(f.integer?'整数。':'数值。')});continue;}
      normalized[f.id]=raw;continue;
    }
    if(typeof raw!=='string'){errors.push({path:f.id,message:f.label+'必须是文本或业务对象身份'});continue;}
    const value=f.type==='text'?raw.trim():raw;normalized[f.id]=value;
    if(f.type==='text'&&(Array.from(value).length<f.minLength||Array.from(value).length>f.maxLength))errors.push({path:f.id,message:f.label+'需为 '+f.minLength+'–'+f.maxLength+' 字'});
    if(f.type==='date'&&(!date(value)||value<f.notBefore||value>f.notAfter))errors.push({path:f.id,message:f.label+'必须在 '+f.notBefore+' 至 '+f.notAfter+' 之间'});
    if(f.type==='instant'&&(!validInstant(value)||Date.parse(value)<Date.parse(f.notBefore)||Date.parse(value)>Date.parse(f.notAfter)))errors.push({path:f.id,message:f.label+'须为带时区的精确时刻，且在 '+f.notBefore+' 至 '+f.notAfter+' 之间'});
    if(f.type==='reference'&&!f.candidates.includes(value))errors.push({path:f.id,message:'该'+f.label+'当前不在可操作范围内'});
  }
  for(const rule of command.constraints??[]){
    const result=evaluatePredicate(model.knowledge,command,rule.predicate,normalized);
    if(result!==true)errors.push({path:rule.field,message:result===false?rule.message:'尚不能核对条件：'+rule.message});
  }
  return {ok:!errors.length,errors,inputs:normalized};
}
export const sameIntent=(a,b)=>canonical({commandId:a.commandId,inputs:a.inputs})===canonical({commandId:b.commandId,inputs:b.inputs});
