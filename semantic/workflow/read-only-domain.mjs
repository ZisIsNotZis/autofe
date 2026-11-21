// Host any validated knowledge model through the existing runtime protocol.
// No site, content genre or presentation is interpreted by this adapter.
import crypto from 'node:crypto';
import {validate,canonical} from '../core.mjs';
import {Rejection} from './protocol.mjs';
export function createReadOnlyDomain(knowledge){
  const verdict=validate(knowledge);if(!verdict.ok)throw Error('Invalid knowledge: '+canonical(verdict.errors));
  const frozen=structuredClone(knowledge),digest=crypto.createHash('sha256').update(canonical(frozen)).digest('hex'),actor={id:'reader',label:'读者'};
  const initialState=()=>({revision:0,receipts:[],events:[]});
  const assertState=state=>{if(canonical(state)!==canonical(initialState()))throw Error('Read-only publication state must not contain mutations');return true;};
  const snapshot=state=>{assertState(state);return structuredClone(frozen);};
  const modelFor=(state,actorId)=>{assertState(state);if(actorId!==actor.id)throw Error('Unknown reader');return {version:'0.6',knowledge:structuredClone(frozen),actor:{...actor},revision:0,relationships:[],commands:[]};};
  return {id:'publication-'+digest.slice(0,16),defaultActor:actor.id,policy:'这里只阅读已注明来源与获取时间的资料，不修改来源内容。外部目标继续到其所属服务，不代表已完成购买、注册或发送。',initialState,assertState,snapshot,modelFor,actorRoster:()=>[{...actor}],execute:async()=>{throw new Rejection('READ_ONLY','本资料没有可提交的业务操作。',422);}};
}
