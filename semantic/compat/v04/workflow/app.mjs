import {compile,canonical} from '../core.mjs';
import {render,verifyDOM,escape} from '../projection.mjs';
import {validateModel} from './contract.mjs';
import {renderCommand} from './command-renderer.mjs';
import {planActivity,renderActivity,verifyActivity} from './activity.mjs';
const $=s=>document.querySelector(s),dialog=$('#command-dialog');
let model,session,selected,taskId,mode='reading',lastReceipt=null,busy=false,uncertain=null,uncertainBinding={},binding={},returnFocus;
const drafts=new Map();
const draftKey=()=>selected+'|'+canonical(binding);
function notice(message,kind='',extra=''){
  for(const id of ['#notice','#dialog-notice']){
    const el=$(id);el.className='notice '+kind;el.textContent=message;el.hidden=!message;
    if(extra){const detail=document.createElement('small');detail.textContent=extra;el.append(detail);}
  }
}
function setBusy(value){
  busy=value;for(const id of ['#actor','#refresh','#retry','#close-command'])$(id).disabled=value;
  const form=$('#command-form');if(form)form.querySelector('fieldset').disabled=value||Boolean(uncertain)||form.dataset.executable!=='true';
  for(const b of document.querySelectorAll('[data-operation]'))b.disabled=value;
}
async function request(url,{body}={}){
  const response=await fetch(url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-CSRF-Token':session.csrf}:{},...(body?{body:JSON.stringify(body)}:{})});
  const payload=await response.json();return {ok:response.ok,status:response.status,...payload};
}
function records(){
  const task=model.knowledge.tasks.find(t=>t.id===taskId)??model.knowledge.tasks[0];taskId=task.id;
  $('#tasks').innerHTML=model.knowledge.tasks.map(t=>`<button data-task="${escape(t.id)}" aria-current="${taskId===t.id}">${escape(t.purpose)}</button>`).join('');
  for(const b of document.querySelectorAll('[data-task]'))b.onclick=()=>{taskId=b.dataset.task;records();};
  const plan=compile(model.knowledge,taskId);$('#records').innerHTML=render(plan,mode);
  const empty=$('#records .empty');if(empty){empty.querySelector('h3').textContent='当前没有记录';empty.querySelector('p').textContent='当前身份可读取的这类记录为空。完成相关操作后，这里会更新。';}
  const read=verifyDOM(plan,$('#records')),activity=verifyActivity(model,$('#activity'));
  $('#verification').textContent=read.ok&&activity.ok?'实际输出的对象、责任、结果与动作归属已通过检查。':'输出未通过语义检查。';
  $('#contract-json').textContent=JSON.stringify({model,lastReceipt},null,2);
}
function showCommand(id,context={},opener){
  if(busy)return;selected=uncertain?uncertain.commandId:id;binding=uncertain?uncertainBinding:context;returnFocus=opener??document.activeElement;
  notice(uncertain?'上次提交结果尚未确认，请先用重试核对结果。':'',uncertain?'error':'');renderDialog();if(!dialog.open)dialog.showModal();
  const first=dialog.querySelector('fieldset:not(:disabled) input:not([type=hidden]),fieldset:not(:disabled) select,fieldset:not(:disabled) textarea');first?.focus();
}
function closeCommand(){
  if(busy)return;dialog.close();selected=null;binding={};
  if(returnFocus?.isConnected)returnFocus.focus();else $('#activity').querySelector('button')?.focus();
}
function activity(){
  const plan=planActivity(model);
  $('#activity').innerHTML=renderActivity(model,mode);
  $('#commands').innerHTML=plan.globalCommands.map(c=>`<button class="new-task" data-operation="${escape(c.id)}" data-binding="{}"><span aria-hidden="true">＋</span>${escape(c.purpose)}</button>`).join('');
  $('#overview').innerHTML=plan.groups.map(g=>`<a class="overview-${g.id}" href="#group-${g.id}"><strong>${g.items.length}</strong><span>${g.label}</span><b aria-hidden="true">↗</b></a>`).join('');
  for(const b of document.querySelectorAll('[data-operation]'))b.onclick=()=>showCommand(b.dataset.operation,JSON.parse(b.dataset.binding??'{}'),b);
  for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===mode);
}
function renderDialog(){
  if(!selected)return;
  if(!model.commands.some(c=>c.id===selected)){dialog.close();selected=null;binding={};return;}
  $('#command-panel').innerHTML=renderCommand(model,selected,drafts.get(draftKey())??{},binding);
  const form=$('#command-form');
  form.oninput=()=>{if(uncertain)return;drafts.set(draftKey(),Object.fromEntries(new FormData(form)));$('#retry').hidden=true;};form.onchange=form.oninput;
  form.onsubmit=event=>{event.preventDefault();if(busy||!form.reportValidity())return;const inputs=Object.fromEntries(new FormData(form));drafts.set(draftKey(),inputs);submit({commandId:selected,inputs,expectedRevision:model.revision,idempotencyKey:crypto.randomUUID()});};
  setBusy(busy);
}
function apply(payload){
  const verdict=validateModel(payload.model);if(!verdict.ok)throw Error('服务端模型未通过契约检查：'+JSON.stringify(verdict.errors));
  const changedActor=model&&model.actor.id!==payload.model.actor.id;
  if(changedActor){drafts.clear();selected=null;binding={};uncertain=null;lastReceipt=null;dialog.close();$('#retry').hidden=true;}
  model=payload.model;if(payload.session)session=payload.session;
  if(payload.receipt)lastReceipt=payload.receipt;
  $('#actor').innerHTML=session.actors.map(a=>`<option value="${escape(a.id)}">${escape(a.label)}</option>`).join('');$('#actor').value=model.actor.id;
  $('#greeting').textContent=model.actor.label+'的工作台';$('#business-label').textContent='/ '+model.knowledge.label;
  $('#revision').textContent=String(model.revision);$('#business-description').textContent=model.knowledge.description;
  activity();records();renderDialog();
}
async function submit(envelope){
  const submittedKey=draftKey();uncertainBinding={...binding};setBusy(true);notice('正在提交，请稍候。');
  try{
    const payload=await request('/api/commands',{body:envelope});
    if(payload.ok){
      drafts.delete(submittedKey);uncertain=null;$('#retry').hidden=true;selected=null;binding={};dialog.close();apply(payload);
      notice(payload.receipt.description,'success',payload.receipt.replayed?'已确认先前保存的结果，没有重复执行。':'');
    }else{
      if(payload.model)apply(payload);notice(payload.error.message,'error',payload.error.code==='STALE_MODEL'?'输入已保留。请核对最新情况后再提交。':'');
      for(const f of payload.error.fields??[]){const el=document.getElementById('error-'+f.path);if(el){el.textContent=f.message;const input=document.querySelector(`[name="${CSS.escape(f.path)}"]`);input?.setAttribute('aria-describedby','error-'+f.path);}}
      uncertain=payload.status>=500?envelope:null;$('#retry').hidden=!uncertain;
    }
  }catch(error){uncertain=envelope;$('#retry').hidden=false;notice('尚未确认提交结果，请不要重复发起同一操作。','error','请用下面的重试按钮核对结果；服务端不会重复执行已保存的操作。');}
  finally{setBusy(false);}
}
$('#close-command').onclick=closeCommand;dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});dialog.addEventListener('close',()=>{if(!dialog.open){selected=null;binding={};}});
$('#retry').onclick=()=>{if(uncertain&&!busy)submit(uncertain);};
$('#actor').onchange=async()=>{
  if(busy)return;setBusy(true);
  try{const payload=await request('/api/demo/session',{body:{actor:$('#actor').value}});if(!payload.ok)throw Error(payload.error.message);apply(payload);notice('');}
  catch(error){notice(error.message,'error');if(model)$('#actor').value=model.actor.id;}
  finally{setBusy(false);}
};
$('#refresh').onclick=async()=>{if(busy)return;setBusy(true);try{const payload=await request('/api/model');if(!payload.ok)throw Error(payload.error.message);apply(payload);notice('已更新当前事项。同身份的输入已保留。');}catch(error){notice(error.message,'error');}finally{setBusy(false);}};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;activity();records();};
try{const payload=await request('/api/model');if(!payload.ok)throw Error(payload.error.message);apply(payload);notice('');}
catch(error){notice('无法载入工作台：'+error.message,'error');}
globalThis.workflow={get model(){return model;},get receipt(){return lastReceipt;},get busy(){return busy;},get activity(){return planActivity(model);},verify:()=>{const read=verifyDOM(compile(model.knowledge,taskId),$('#records')),activity=verifyActivity(model,$('#activity'));return {ok:read.ok&&activity.ok,read,activity};}};
