// Reference business rules execute on the server. No UI imports or component decisions.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {canonical} from '../core.mjs';
import {validateModel,validateInputs} from './contract.mjs';
import {Rejection,beginCommand,finishCommand} from './protocol.mjs';
import {day,addDays} from './calendar.mjs';
export {Rejection} from './protocol.mjs';
export {day,addDays} from './calendar.mjs';
export const POLICY=fs.readFileSync(new URL('./POLICY.md',import.meta.url),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
export function initialState(now=new Date().toISOString(),seed=true){
  return {format:1,revision:0,createdAt:now,updatedAt:now,
    actors:[{id:'lin',label:'林澄',role:'borrower'},{id:'chen',label:'陈屿',role:'borrower'},{id:'zhou',label:'周宁',role:'custodian'}],
    assets:[{id:'camera',name:'便携相机',category:'影像设备'},{id:'recorder',name:'采访录音机',category:'录音设备'},{id:'projector',name:'移动投影仪',category:'演示设备'}],
    loans:seed?[{id:'loan-sample',assetId:'recorder',borrowerId:'lin',purpose:'演示样例：社区采访录音',due:addDays(day(now),7),status:'pending',decision:'',createdAt:now,updatedAt:now}]:[],events:[],receipts:[]};
}
export function assertState(s){
  if(s?.format!==1||!Number.isSafeInteger(s.revision)||s.revision<0||!Array.isArray(s.actors)||!Array.isArray(s.assets)||!Array.isArray(s.loans)||!Array.isArray(s.events)||!Array.isArray(s.receipts))throw Error('Invalid persisted state format');
  const unique=(rows,name)=>{if(rows.some(r=>!r||typeof r.id!=='string')||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Duplicate or invalid '+name);};
  unique(s.actors,'actor');unique(s.assets,'asset');unique(s.loans,'loan');unique(s.events,'event');
  if(s.actors.some(a=>!['borrower','custodian'].includes(a.role)||typeof a.label!=='string')||s.assets.some(a=>typeof a.name!=='string'||typeof a.category!=='string'))throw Error('Invalid actor or resource');
  for(const l of s.loans)if(!s.assets.some(a=>a.id===l.assetId)||!s.actors.some(a=>a.id===l.borrowerId)||!['pending','on-loan','returned','rejected','cancelled'].includes(l.status))throw Error('Invalid loan relationship or state');
  const active=s.loans.filter(l=>l.status==='on-loan').map(l=>l.assetId);if(new Set(active).size!==active.length)throw Error('Double allocation of a resource');
  if(s.events.length!==s.revision||s.events.some((e,i)=>e.revision!==i+1))throw Error('Invalid revision/event history');
  for(const e of s.events)if(!s.actors.some(a=>a.id===e.actorId)||!s.loans.some(l=>l.id===e.loanId&&l.assetId===e.assetId))throw Error('Invalid event identity');
  if(s.receipts.length!==s.events.length||new Set(s.receipts.map(r=>r.actorId+':'+r.key)).size!==s.receipts.length||new Set(s.receipts.map(r=>r.receipt?.id)).size!==s.receipts.length)throw Error('Invalid receipt history');
  for(const r of s.receipts)if(!s.events.some(e=>e.revision===r.receipt?.revision&&e.actorId===r.actorId&&e.loanId===r.receipt?.record)||typeof r.intent!=='string')throw Error('Receipt/event mismatch');
  return true;
}
export function snapshot(state,actorId){
  const actor=state.actors.find(a=>a.id===actorId);if(!actor)throw Error('Unknown session actor');
  const loans=state.loans.filter(l=>actor.role==='custodian'||l.borrowerId===actor.id);
  const visible=new Set(loans.map(l=>l.id));
  const events=state.events.filter(e=>actor.role==='custodian'||visible.has(e.loanId));
  const participants=new Set([actorId,...loans.map(l=>l.borrowerId),...events.map(e=>e.actorId),...state.actors.filter(a=>a.role==='custodian'&&loans.some(l=>l.status==='pending')).map(a=>a.id)]);
  return {revision:state.revision,updatedAt:state.updatedAt,actor,assets:state.assets.map(a=>{
    const occupied=state.loans.find(l=>l.assetId===a.id&&l.status==='on-loan');return {...a,status:occupied?'借出中':'可借用'};
  }),loans,events,people:state.actors.filter(a=>participants.has(a.id)).map(({id,label})=>({id,label}))};
}
const states={pending:'待审核','on-loan':'借用中',returned:'已归还',rejected:'已驳回',cancelled:'已撤销'};
const commandRoles={'request-loan':'borrower','approve-loan':'custodian','reject-loan':'custodian','cancel-loan':'borrower','return-loan':'borrower'};
export function modelFor(state,actorId,now=new Date().toISOString(),origin='http://127.0.0.1:4176'){
  const data=snapshot(state,actorId),actor=data.actor,today=day(now),latest=addDays(today,14);
  const sourceId='runtime-state',policyId='loan-policy';
  const knowledge={version:'0.3',id:'equipment-loans',label:'团队设备借用',description:'照看正在借用的设备，了解申请进展，处理需要你回复的事项。',sources:[
    {id:sourceId,url:origin+'/api/snapshot',sha256:sha(canonical(data)),retrievedAt:now,artifact:'session-filtered-snapshot.json',scope:'当前演示身份可读的设备状态、申请和事件；不是实际机构数据。'},
    {id:policyId,url:origin+'/policy',sha256:sha(POLICY),retrievedAt:now,artifact:'POLICY.md',scope:'本地演示规则 v1；人物、设备和初始申请均为虚构样例。'},
  ],concepts:[
    {id:'equipment',label:'共享设备',properties:[{id:'name',label:'设备名称',type:'text'},{id:'category',label:'设备类型',type:'text'},{id:'status',label:'当前状态',type:'text'}]},
    {id:'loan',label:'借用申请',properties:[{id:'equipment',label:'设备',type:'reference',collection:'assets'},{id:'borrower',label:'申请人',type:'reference',collection:'people'},{id:'purpose',label:'用途',type:'text'},{id:'due',label:'约定归还日期',type:'date'},{id:'status',label:'申请状态',type:'text'},{id:'decision',label:'处理说明',type:'text'}]},
    {id:'event',label:'业务事件',properties:[{id:'occurred',label:'时间（UTC）',type:'instant'},{id:'actor',label:'执行人',type:'reference',collection:'people'},{id:'action',label:'发生的事',type:'text'},{id:'subject',label:'相关设备',type:'reference',collection:'assets'},{id:'sequence',label:'提交顺序',type:'number'}]},
    {id:'participant',label:'业务参与者',properties:[{id:'name',label:'姓名',type:'text'}]},
  ],collections:[],statements:[
    {id:'demo-boundary',text:'本地演示：操作只改变本机样例数据；身份切换不是真实登录。',source:policyId},
    {id:'loan-period',text:'申请归还日期为 '+today+' 至 '+latest+'；用途为 2–200 字。审批时再次检查期限和库存。',source:policyId},
    {id:'loan-authority',text:'借用人只能操作自己的申请；设备管理员负责批准或驳回。待审核不占库存。',source:policyId},
  ],relations:[],tasks:[]};
  const collection=(id,label,concept,records,by,meaning)=>({id,label,concept,records,order:{by,direction:id==='history'?'descending':'ascending',meaning},coverage:{kind:'complete',asOf:state.updatedAt,description:'当前演示身份可读取的全部'+label+'，不代表所有身份的数据。'},source:sourceId});
  knowledge.collections=[
    collection('assets','设备目录','equipment',data.assets.map(a=>({id:a.id,label:a.name,values:{name:a.name,category:a.category,status:a.status}})),'name','按设备名称排列，无优先级含义。'),
    collection('loans',actor.role==='custodian'?'团队借用申请':'我的借用申请','loan',data.loans.map(l=>({id:l.id,label:state.assets.find(a=>a.id===l.assetId).name+' · '+data.people.find(a=>a.id===l.borrowerId).label,values:{equipment:l.assetId,borrower:l.borrowerId,purpose:l.purpose,due:l.due,status:states[l.status],decision:l.decision}})),'due','按约定归还日期由早到晚排列。'),
    collection('history','操作记录','event',data.events.map(e=>({id:e.id,values:{occurred:e.at,actor:e.actorId,action:e.description,subject:e.assetId,sequence:e.revision}})),'sequence','按服务端实际提交顺序由新到旧排列；相同时间戳也保持顺序。'),
    collection('people','相关参与者','participant',data.people.map(p=>({id:p.id,label:p.label,values:{name:p.label}})),'name','按参与者姓名排列。'),
  ];
  // A reference dictionary is not itself a user reading task.
  for(const c of knowledge.collections.filter(c=>c.id!=='people')){
    knowledge.tasks.push({id:'inspect-'+c.id,purpose:c.label,verb:'inspect',subject:c.id,fields:knowledge.concepts.find(x=>x.id===c.concept).properties.map(f=>f.id),context:['demo-boundary',...(c.id==='loans'?['loan-period','loan-authority']:[])],requires:[]});
    knowledge.relations.push({id:'policy-'+c.id,type:'qualifies',from:'demo-boundary',to:c.id});
  }
  const reference=(id,label,collection,candidates)=>({id,label,type:'reference',required:true,collection,candidates});
  const text=(id,label)=>({id,label,type:'text',required:true,minLength:2,maxLength:200});
  const availableAssets=state.assets.filter(a=>!state.loans.some(l=>l.assetId===a.id&&l.status==='on-loan')&&!state.loans.some(l=>l.assetId===a.id&&l.borrowerId===actor.id&&l.status==='pending')).map(a=>a.id);
  const ownPending=data.loans.filter(l=>l.status==='pending'&&l.borrowerId===actor.id).map(l=>l.id);
  const ownActive=data.loans.filter(l=>l.status==='on-loan'&&l.borrowerId===actor.id).map(l=>l.id);
  const pending=data.loans.filter(l=>l.status==='pending').map(l=>l.id);
  const approvable=data.loans.filter(l=>l.status==='pending'&&l.due>=today&&!state.loans.some(other=>other.assetId===l.assetId&&other.status==='on-loan')).map(l=>l.id);
  const command=(id,purpose,input,allowed,reason,description)=>({id,purpose,input,constraints:[],availability:{allowed,reason},outcome:{code:id+'-completed',description}});
  const borrower=actor.role==='borrower',custodian=actor.role==='custodian';
  const model={version:'0.5',knowledge,actor:{id:actor.id,label:actor.label},revision:state.revision,commands:[
    command('request-loan','申请借用设备',[reference('asset','设备','assets',availableAssets),text('purpose','用途'),{id:'due',label:'归还日期',type:'date',required:true,notBefore:today,notAfter:latest}],borrower&&!!availableAssets.length,!borrower?'仅借用人可发起申请':availableAssets.length?'申请后等待管理员审核；当前不会占用库存':'当前没有可申请的设备，或你已提交相关申请','生成一份待审申请，不直接借出设备。'),
    command('approve-loan','批准并借出',[reference('loan','待审申请','loans',approvable)],custodian&&!!approvable.length,!custodian?'仅设备管理员可批准':approvable.length?'批准时再次检查设备可用性与归还期限':'当前没有设备可用且期限有效的待审申请','申请变为借用中，设备占用一次。'),
    command('reject-loan','驳回申请',[reference('loan','待审申请','loans',pending),text('reason','驳回理由')],custodian&&!!pending.length,!custodian?'仅设备管理员可驳回':pending.length?'提供理由后，申请将结束':'当前没有待审申请','申请变为已驳回，保留处理理由。'),
    command('cancel-loan','撤销我的申请',[reference('loan','我的待审申请','loans',ownPending)],borrower&&!!ownPending.length,!borrower?'仅申请人可撤销自己的申请':ownPending.length?'撤销后保留记录，可重新申请':'当前没有你可撤销的待审申请','申请变为已撤销。'),
    command('return-loan','归还我的设备',[reference('loan','我的借用记录','loans',ownActive)],borrower&&!!ownActive.length,!borrower?'仅借用人可归还自己的设备':ownActive.length?'确认已归还设备后，设备重新可借':'当前没有你可归还的设备','借用记录变为已归还，释放设备。'),
  ].filter(c=>commandRoles[c.id]===actor.role),relationships:[]};
  const person=id=>{const a=data.people.find(a=>a.id===id);return {id:a.id,label:a.label};};
  for(const loan of data.loans){
    const equipment=state.assets.find(a=>a.id===loan.assetId).name,subject={collection:'loans',record:loan.id,label:equipment};
    if(loan.status==='on-loan')model.relationships.push({id:'responsibility-'+loan.id,kind:'responsibility',subject,owner:person(loan.borrowerId),due:{date:loan.due,timeZone:'Asia/Shanghai'},description:'正在借用'+equipment+'，请在约定日期前归还。'});
    if(loan.status==='pending'){
      const busy=state.loans.some(l=>l.assetId===loan.assetId&&l.status==='on-loan');
      const constraint=loan.due<today?'约定归还日期已过，当前不能批准。':busy?'设备已被借出，归还后才能批准；当前仍可驳回。':'尚未占用设备库存，等待管理员作出决定。';
      model.relationships.push({id:'request-'+loan.id,kind:'request',subject,requester:person(loan.borrowerId),respondents:state.actors.filter(a=>a.role==='custodian').map(a=>person(a.id)),requestedAt:loan.createdAt,description:person(loan.borrowerId).label+'申请借用'+equipment+'，用途：'+loan.purpose+'。计划于'+loan.due+'归还。'+constraint});
    }
    if(loan.status==='rejected')model.relationships.push({id:'decision-'+loan.id,kind:'decision',subject,recipient:person(loan.borrowerId),outcome:'declined',reason:loan.decision,decidedAt:loan.updatedAt,description:equipment+'的借用申请未获批准。'});
  }
  const check=validateModel(model);if(!check.ok)throw Error('Invalid server model: '+canonical(check.errors));
  return model;
}
export function execute(state,actorId,request,now=new Date().toISOString()){
  assertState(state);
  const started=beginCommand(state,actorId,request);if(started.replay)return started.replay;const {actor}=started;
  const role=Object.hasOwn(commandRoles,request.commandId)?commandRoles[request.commandId]:undefined;
  if(!role)throw new Rejection('UNKNOWN_COMMAND','未知业务操作。',400);
  if(actor.role!==role)throw new Rejection('FORBIDDEN','当前身份无权执行这项操作。',403);
  const model=modelFor(state,actorId,now);
  const check=validateInputs(model,request.commandId,request.inputs);
  if(!check.ok)throw new Rejection('INVALID_INPUT','请核对业务输入。',422,check.errors);
  const input=check.inputs,next=structuredClone(state);let loan,description;
  if(request.commandId==='request-loan'){
    const asset=next.assets.find(a=>a.id===input.asset);
    if(!asset||next.loans.some(l=>l.assetId===asset.id&&l.status==='on-loan'))throw new Rejection('UNAVAILABLE','设备已被借出。',409);
    if(next.loans.some(l=>l.assetId===asset.id&&l.borrowerId===actorId&&l.status==='pending'))throw new Rejection('DUPLICATE_PENDING','你已申请这件设备。',409);
    loan={id:'loan-'+crypto.randomUUID(),assetId:asset.id,borrowerId:actorId,purpose:input.purpose,due:input.due,status:'pending',decision:'',createdAt:now,updatedAt:now};next.loans.push(loan);description='提交借用申请';
  }else{
    loan=next.loans.find(l=>l.id===input.loan);if(!loan)throw new Rejection('NOT_FOUND','申请不存在或不可操作。',404);
    if(['cancel-loan','return-loan'].includes(request.commandId)&&loan.borrowerId!==actorId)throw new Rejection('FORBIDDEN','不能操作其他人的申请。',403);
    if(request.commandId==='approve-loan'){
      if(loan.status!=='pending'||loan.due<day(now)||next.loans.some(l=>l.assetId===loan.assetId&&l.status==='on-loan'))throw new Rejection('UNAVAILABLE','状态、归还期限或设备可用性已经改变。',409);
      loan.status='on-loan';loan.decision='设备管理员已批准';description='批准申请，设备借出';
    }else if(request.commandId==='reject-loan'){
      if(loan.status!=='pending')throw new Rejection('INVALID_STATE','只能驳回待审申请。',409);
      loan.status='rejected';loan.decision=input.reason;description='驳回申请：'+input.reason;
    }else if(request.commandId==='cancel-loan'){
      if(loan.status!=='pending')throw new Rejection('INVALID_STATE','只能撤销待审申请。',409);
      loan.status='cancelled';loan.decision='申请人已撤销';description='撤销自己的申请';
    }else if(request.commandId==='return-loan'){
      if(loan.status!=='on-loan')throw new Rejection('INVALID_STATE','只能归还借用中的设备。',409);
      loan.status='returned';loan.decision='借用人已归还';description='归还设备，释放库存';
    }
    loan.updatedAt=now;
  }
  const result=finishCommand(state,next,actorId,request,{record:loan.id,description,event:{loanId:loan.id,assetId:loan.assetId}},now);assertState(result.state);return result;
}
export const equipmentDomain={id:'equipment-loans',defaultActor:'lin',policy:POLICY,initialState,assertState,execute,modelFor,snapshot,
  actorRoster:state=>state.actors.map(a=>({id:a.id,label:a.label+' · '+(a.role==='custodian'?'设备管理员':'借用人')})),
};
