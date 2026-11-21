// A generic reading presentation over the same runtime protocol. No source,
// domain, role, status or operation identifier is interpreted here.
import {compile} from '../core.mjs';
import {render,verifyDOM,escape,revealEvidenceTarget} from '../projection.mjs';
import {validateModel,validateInputs} from './contract.mjs';
import {renderCommand,readCommandInputs} from './command-renderer.mjs';
import {eligibleCandidates,evaluatePredicate} from './rules.mjs';
import {syncInstantInput} from './instant-input.mjs';
import {loadRuntimeArtifacts} from './runtime-artifacts.mjs';
import {ReaderQueryController} from '../reader-query.mjs';
const $=selector=>document.querySelector(selector),drafts=new Map();let model,session,task,plan,policy='reading',selected,busy=false,pending=null;
const context={experience:'publication'},key=id=>model.knowledge.id+'|'+model.actor.id+'|'+id;
// #1601: same rule as the offline reader -- the empty answer names its cause, and the cause is
// measured by asking the same engine for the count under the other connector.
const localQueryEditor=new ReaderQueryController($('#reader-query'),()=>renderResults(),undefined,{countAlternative:query=>compile(model.knowledge,task,query,{match:'any'}).records.length});let localQueryScope;
function notice(text='',kind=''){const el=$('#notice');el.textContent=text;el.dataset.kind=kind;}
function locked(){return busy||Boolean(pending);}
function syncLock(){
  $('#actor').disabled=locked();$('#refresh').disabled=locked();$('#retry').disabled=busy;
  $('#recovery').hidden=!pending;for(const form of document.querySelectorAll('form[data-command]'))form.querySelector('fieldset').disabled=locked()||form.dataset.executable!=='true';
  for(const button of document.querySelectorAll('[data-runtime-choice]'))button.disabled=locked();
}
async function request(url,body){const response=await fetch(url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-CSRF-Token':session.csrf}:{},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,ok:response.ok,...await response.json()};}
function renderResults(){
  const reading=model.knowledge.tasks.find(t=>t.id===task)??model.knowledge.tasks[0];task=reading.id;
  const scope=JSON.stringify([model.knowledge.id,model.actor.id,task]),reset=scope!==localQueryScope;localQueryScope=scope;
  const query=localQueryEditor.setBase(compile(model.knowledge,task),model.knowledge.version,{reset});plan=compile(model.knowledge,task,query,{match:localQueryEditor.match??'all'});$('#reader-output').innerHTML=render(plan,policy,false,context);localQueryEditor.update(plan);
  $('#local-query-panel').hidden=$('#reader-query').hidden;if(reset)$('#local-query-panel').open=!model.commands.some(c=>c.availability.allowed&&c.input.length);
  $('#local-query-panel summary').textContent=Object.keys(query).length?'筛选当前资料 · '+Object.keys(query).length+' 项条件，'+plan.records.length+' 条匹配':'在当前资料中查找';
  for(const detail of document.querySelectorAll('#reader-output .evidence'))detail.hidden=true;
  $('#tasks').hidden=model.knowledge.tasks.length<2;$('#tasks').innerHTML=model.knowledge.tasks.map(t=>`<button data-runtime-task="${escape(t.id)}" aria-current="${t.id===task}">${escape(t.purpose)}</button>`).join('');
  for(const button of document.querySelectorAll('[data-runtime-task]'))button.onclick=()=>{task=button.dataset.runtimeTask;renderResults();};document.body.dataset.policy=policy;
}
function fieldError(form,id,text){const input=[...form.querySelectorAll('[data-input]')].find(el=>el.dataset.input===id);if(input)input.querySelector('.field-error').textContent=text;}
function connectForm(form,command){
  for(const field of command.input){const textarea=form.elements.namedItem(field.id);if(field.type==='text'&&field.maxLength<=120&&textarea?.tagName==='TEXTAREA'){textarea.rows=1;textarea.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();form.requestSubmit();}});}}
  const dependencies=()=>{const inputs=readCommandInputs(form,command);for(const field of command.input){const select=form.elements.namedItem(field.id);if(field.type==='reference'&&select?.tagName==='SELECT'){const allowed=eligibleCandidates(model,command,field,inputs);for(const option of select.options)if(option.value)option.disabled=!allowed.includes(option.value);}fieldError(form,field.id,(command.constraints??[]).filter(rule=>rule.field===field.id&&evaluatePredicate(model.knowledge,command,rule.predicate,inputs)===false).map(rule=>rule.message).join(' '));}};
  form.oninput=event=>{if(locked())return;syncInstantInput(event.target);drafts.set(key(command.id),readCommandInputs(form,command));dependencies();};form.onchange=form.oninput;
  form.onsubmit=event=>{event.preventDefault();if(locked()||!form.reportValidity())return;const input=readCommandInputs(form,command),validation=validateInputs(model,command.id,input);drafts.set(key(command.id),input);if(!validation.ok){for(const error of validation.errors)fieldError(form,error.path,error.message);return;}pending={actor:model.actor.id,draftKey:key(command.id),envelope:{commandId:command.id,inputs:validation.inputs,expectedRevision:model.revision,idempotencyKey:crypto.randomUUID()}};sendPending();};dependencies();
}
function renderOperations(){
  const allowed=model.commands.filter(c=>c.availability.allowed),inputs=allowed.filter(c=>c.input.length),simple=allowed.filter(c=>!c.input.length);if(!inputs.some(c=>c.id===selected))selected=inputs[0]?.id;
  $('#operation-choices').hidden=inputs.length<2;$('#operation-choices').innerHTML=inputs.map(c=>`<button data-runtime-choice="${escape(c.id)}" aria-current="${c.id===selected}">${escape(c.purpose)}</button>`).join('');
  for(const button of document.querySelectorAll('[data-runtime-choice]'))button.onclick=()=>{if(locked())return;selected=button.dataset.runtimeChoice;renderOperations();};
  const form=c=>renderCommand(model,c.id,drafts.get(key(c.id))??{}, {},{idPrefix:'runtime-'+c.id+'-'});
  $('#input-operations').innerHTML=selected?form(inputs.find(c=>c.id===selected)):'';$('#simple-operations').innerHTML=simple.map(form).join('');for(const element of document.querySelectorAll('form[data-command]'))connectForm(element,allowed.find(c=>c.id===element.dataset.command));syncLock();
}
async function apply(payload){
  const validation=validateModel(payload.model);if(!validation.ok)throw Error('服务端资料未通过语义契约检查。');
  // A reading-only profile must reject obligations it does not yet present.
  // Workbench is the existing presentation for responsibility/request workflows.
  if(payload.model.relationships?.length)throw Error('此阅读表现尚未承载责任与请求，请使用工作台表现。');
  const nextContext=await loadRuntimeArtifacts(payload.model.knowledge.assets,context.artifacts);
  context.artifacts=nextContext.artifacts;
  model=payload.model;if(payload.session)session=payload.session;
  document.title=model.knowledge.label;$('.reader-wordmark').textContent=model.knowledge.label;$('#description').textContent=model.knowledge.description;$('#actor-control').hidden=session.actors.length<2;$('#actor').innerHTML=session.actors.map(a=>`<option value="${escape(a.id)}">${escape(a.label)}</option>`).join('');$('#actor').value=model.actor.id;renderResults();renderOperations();
}
async function sendPending(){
  if(busy||!pending)return;const operation=pending;if(operation.actor!==model.actor.id){notice('身份上下文已经变化，不能在另一身份下重试。','error');return;}
  const before=plan?.records?.map(r=>r.id)??[];busy=true;syncLock();notice('正在取得操作结果…');
  try{
    const payload=await request('/api/commands',operation.envelope);
    if(payload.ok){await apply(payload);pending=null;notice(payload.receipt.description+(payload.receipt.replayed?' 已核对先前保存的结果，没有重复执行。':''));
      const after=plan.records?.map(r=>r.id)??[],appended=before.length&&after.length>before.length&&before.every((id,index)=>id===after[index]),target=appended?[...document.querySelectorAll('#reader-output [data-record]')].find(el=>el.dataset.record===after[before.length]):$('#reader-output');target?.scrollIntoView({block:'start'});
    }else{if(payload.status<500)pending=null;if(payload.model)await apply(payload);notice(payload.error?.message??'未完成操作，保留此前资料。','error');for(const error of payload.error?.fields??[]){const form=[...document.querySelectorAll('form[data-command]')].find(f=>f.dataset.command===operation.envelope.commandId);if(form)fieldError(form,error.path,error.message);}}
  }catch(error){notice('尚未确认操作结果；输入已保留，请核对上次结果后再继续。','error');}
  finally{busy=false;syncLock();}
}
$('#reader-output').addEventListener('click',event=>revealEvidenceTarget(event,$('#reader-output')));
$('#reader-policy').onchange=event=>{policy=event.target.value;if(model)renderResults();};
$('#retry').onclick=sendPending;
$('#actor').onchange=async event=>{if(locked())return;const actor=event.target.value;event.target.value=model.actor.id;busy=true;syncLock();try{const payload=await request('/api/demo/session',{actor});if(!payload.ok)throw Error(payload.error.message);await apply(payload);notice('已更新当前身份可读取的资料。');}catch(error){notice(error.message,'error');}finally{busy=false;syncLock();}};
$('#refresh').onclick=async()=>{if(locked())return;busy=true;syncLock();try{const payload=await request('/api/model');if(!payload.ok)throw Error(payload.error.message);await apply(payload);notice('已更新当前资料。');}catch(error){notice(error.message,'error');}finally{busy=false;syncLock();}};
globalThis.runtimeReader={get model(){return model;},get plan(){return plan;},get busy(){return busy;},get pending(){return pending?{actor:pending.actor,commandId:pending.envelope.commandId}:null;},verify(){try{if(!model||$('#actor').value!==model.actor.id||$('.reader-wordmark').textContent!==model.knowledge.label||$('#description').textContent!==model.knowledge.description)return {ok:false};const allowed=model.commands.filter(c=>c.availability.allowed),expected=[...allowed.filter(c=>!c.input.length).map(c=>c.id),...(selected?[selected]:[])].sort(),actual=[...document.querySelectorAll('form[data-command]')].map(f=>f.dataset.command).sort();if(JSON.stringify(expected)!==JSON.stringify(actual))return {ok:false};for(const form of document.querySelectorAll('form[data-command]')){const command=allowed.find(c=>c.id===form.dataset.command);if(form.querySelector('h2')?.textContent!==command.purpose||form.querySelector('button[type=submit]')?.textContent!==command.purpose)return {ok:false};for(const f of command.input){const el=[...form.querySelectorAll('[data-input]')].find(e=>e.dataset.input===f.id);if(!el||el.querySelector('label')?.firstChild.textContent.trim()!==f.label.trim()||!form.elements.namedItem(f.id))return {ok:false};}}localQueryEditor.verify(plan);return verifyDOM(plan,$('#reader-output'),context);}catch(error){return {ok:false,error:error.message};}}};
busy=true;syncLock();
try{const payload=await request('/api/model');if(!payload.ok)throw Error(payload.error.message);await apply(payload);notice('');}catch(error){notice('无法载入资料：'+error.message,'error');}finally{busy=false;syncLock();}
