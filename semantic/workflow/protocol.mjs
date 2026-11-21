// Shared server-side submission protocol. Domain rules are supplied separately.
import crypto from 'node:crypto';
import {canonical} from '../core.mjs';
export class Rejection extends Error{
  constructor(code,message,status=422,fields=[]){super(message);this.code=code;this.status=status;this.fields=fields;}
}
export function beginCommand(state,actorId,request){
  if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(k=>!['commandId','inputs','expectedRevision','idempotencyKey'].includes(k)))throw new Rejection('BAD_REQUEST','提交包含未声明字段；身份与权限由服务端会话确定。',400);
  if(typeof request.idempotencyKey!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(request.idempotencyKey))throw new Rejection('BAD_KEY','请提供有效的幂等键。',400);
  const actor=state.actors.find(a=>a.id===actorId);if(!actor)throw new Rejection('UNAUTHORIZED','没有有效的演示会话。',401);
  const intent=canonical({commandId:request.commandId,inputs:request.inputs});
  const previous=state.receipts.find(r=>r.actorId===actorId&&r.key===request.idempotencyKey);
  if(previous){if(previous.intent!==intent)throw new Rejection('KEY_REUSED','同一个幂等键不能用于不同业务输入。',409);return {actor,intent,replay:{state,receipt:{...previous.receipt,replayed:true},changed:false}};}
  if(!Number.isSafeInteger(request.expectedRevision))throw new Rejection('BAD_REVISION','请提供模型版本。',400);
  if(request.expectedRevision!==state.revision)throw new Rejection('STALE_MODEL','其他操作已改变状态。已提供最新模型；请保留输入并核对后重新提交。',409);
  return {actor,intent};
}
export function finishCommand(before,next,actorId,request,{record,description,event={}},now){
  next.revision=before.revision+1;next.updatedAt=now;
  next.events.push({...event,id:'event-'+crypto.randomUUID(),revision:next.revision,actorId,description,at:now});
  const receipt={id:'receipt-'+crypto.randomUUID(),commandId:request.commandId,record,revision:next.revision,description,at:now,replayed:false};
  next.receipts.push({actorId,key:request.idempotencyKey,intent:canonical({commandId:request.commandId,inputs:request.inputs}),receipt});
  return {state:next,receipt,changed:true};
}
