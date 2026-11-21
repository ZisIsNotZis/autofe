// Reference domain adapter. No frontend imports, role names or ticket statuses in the host.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {canonical} from '../../core.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {Rejection,beginCommand,finishCommand} from '../../workflow/protocol.mjs';
import {day,addDays} from '../../workflow/calendar.mjs';
export const POLICY=fs.readFileSync(new URL('./POLICY.md',import.meta.url),'utf8');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
const roleLabels={reporter:'报修人',dispatcher:'调度员',engineer:'处理人'};
const commandRoles={'submit-report':'reporter','assign-work':'dispatcher','decline-report':'dispatcher','adjust-owner':'dispatcher','submit-solution':'engineer','confirm-solution':'reporter','reopen-work':'reporter'};
const stateLabels={new:'待分派',assigned:'处理中','awaiting-confirmation':'待报修人确认',closed:'已确认解决',declined:'未受理'};
export function initialState(now=new Date().toISOString(),seed=true){
  return {domain:'support-tickets',format:1,revision:0,createdAt:now,updatedAt:now,
    actors:[{id:'mei',label:'梅宁',role:'reporter'},{id:'fang',label:'方禾',role:'reporter'},{id:'qiao',label:'乔安',role:'dispatcher'},{id:'han',label:'韩青',role:'engineer'},{id:'xu',label:'许简',role:'engineer'}],
    categories:[{id:'category-network',label:'网络连接'},{id:'category-apps',label:'协作应用'},{id:'category-access',label:'账号与访问'}],
    tickets:seed?[{id:'ticket-sample',categoryId:'category-apps',reporterId:'mei',title:'共享文档无法打开',problem:'项目共享文档出现访问错误，无法正常协作。',status:'new',assigneeId:null,due:null,declineReason:'',solutions:[],followups:[],createdAt:now,updatedAt:now}]:[],events:[],receipts:[]};
}
export function assertState(state){
  if(state?.domain!=='support-tickets'||state.format!==1||!Number.isSafeInteger(state.revision)||state.revision<0||['actors','categories','tickets','events','receipts'].some(k=>!Array.isArray(state[k])))throw Error('Not a valid support domain state');
  for(const key of ['actors','categories','tickets','events'])if(new Set(state[key].map(x=>x.id)).size!==state[key].length)throw Error('Duplicate domain identity');
  if(state.actors.some(a=>!Object.hasOwn(roleLabels,a.role)||typeof a.label!=='string'))throw Error('Invalid support actor');
  for(const t of state.tickets){
    if(!Object.hasOwn(stateLabels,t.status)||!state.categories.some(c=>c.id===t.categoryId)||!state.actors.some(a=>a.id===t.reporterId&&a.role==='reporter')||!Array.isArray(t.solutions)||!Array.isArray(t.followups))throw Error('Invalid ticket relation');
    if(['assigned','awaiting-confirmation','closed'].includes(t.status)&&(!state.actors.some(a=>a.id===t.assigneeId&&a.role==='engineer')||!/^\d{4}-\d{2}-\d{2}$/.test(t.due??'')))throw Error('Assigned ticket requires a person and date');
    if(['new','declined'].includes(t.status)&&(t.assigneeId!==null||t.due!==null))throw Error('Unassigned ticket has an invalid owner');
    if(t.status==='declined'&&!t.declineReason.trim())throw Error('Decision lacks reason');
    if(['awaiting-confirmation','closed'].includes(t.status)&&!t.solutions.length)throw Error('Resolution cannot be confirmed before a solution');
    for(const s of t.solutions)if(!state.actors.some(a=>a.id===s.authorId&&a.role==='engineer')||typeof s.text!=='string'||!s.text.trim())throw Error('Invalid solution');
    for(const f of t.followups)if(f.authorId!==t.reporterId||typeof f.text!=='string'||!f.text.trim())throw Error('Invalid followup');
  }
  if(state.events.length!==state.revision||state.events.some((e,i)=>e.revision!==i+1||!state.tickets.some(t=>t.id===e.ticketId)||!state.actors.some(a=>a.id===e.actorId)))throw Error('Invalid support event ledger');
  if(state.receipts.length!==state.events.length||new Set(state.receipts.map(r=>r.actorId+':'+r.key)).size!==state.receipts.length)throw Error('Invalid support receipts');
  for(const r of state.receipts)if(!state.events.some(e=>e.revision===r.receipt?.revision&&e.actorId===r.actorId&&e.ticketId===r.receipt?.record))throw Error('Receipt/event mismatch');
  return true;
}
export function snapshot(state,actorId){
  const actor=state.actors.find(a=>a.id===actorId);if(!actor)throw Error('Unknown support actor');
  const tickets=state.tickets.filter(t=>actor.role==='dispatcher'||actor.role==='reporter'&&t.reporterId===actor.id||actor.role==='engineer'&&t.assigneeId===actor.id);
  const visible=new Set(tickets.map(t=>t.id));
  const events=state.events.filter(e=>visible.has(e.ticketId));
  const participants=new Set([actorId,...tickets.flatMap(t=>[t.reporterId,t.assigneeId,...t.solutions.map(s=>s.authorId),...t.followups.map(f=>f.authorId)]),...events.map(e=>e.actorId),...state.actors.filter(a=>a.role==='dispatcher'&&tickets.some(t=>t.status==='new')).map(a=>a.id)]);
  return {domain:state.domain,revision:state.revision,updatedAt:state.updatedAt,actor,categories:state.categories,tickets,events,people:state.actors.filter(a=>participants.has(a.id)).map(({id,label})=>({id,label})),engineers:state.actors.filter(a=>a.role==='engineer'&&(actor.role==='dispatcher'||tickets.some(t=>t.assigneeId===a.id)))};
}
const property=(id,label,type='text')=>({id,label,type});
export function modelFor(state,actorId,now=new Date().toISOString(),origin='http://127.0.0.1:4177'){
  assertState(state);const data=snapshot(state,actorId),actor=data.actor;
  const name=id=>{const person=data.people.find(a=>a.id===id);if(!person)throw Error('Snapshot lacks referenced participant: '+id);return person.label;};
  const person=id=>({id,label:name(id)}),subject=t=>({collection:'tickets',record:t.id,label:t.title});
  const knowledge={version:'0.3',id:'support-work',label:'异步报修协作',description:'报告问题、交接处理责任，并在确认解决后结束工作。',sources:[
    {id:'support-state',url:origin+'/api/snapshot',sha256:hash(canonical(data)),retrievedAt:now,artifact:'support-session-snapshot.json',scope:'当前演示身份可读的工单、方案和事件；不是真实报修数据。'},
    {id:'support-policy',url:origin+'/policy',sha256:hash(POLICY),retrievedAt:now,artifact:'support/POLICY.md',scope:'虚构的日级异步报修规则，不是紧急响应或分钟级 SLA。'},
  ],concepts:[
    {id:'support-category',label:'问题分类',properties:[property('name','分类名称')]},
    {id:'support-ticket',label:'报修工单',properties:[property('title','问题'),property('reporter','报修人'),property('category','分类'),property('status','当前状态'),{...property('assignee','处理人','reference'),collection:'engineers'},property('due','原定完成日期','date'),property('problem','原始问题'),property('solution','最近解决方案'),property('feedback','最近补充问题'),property('decision','不受理原因')]},
    {id:'support-solution',label:'解决方案',properties:[property('ticket','所属问题'),property('author','提出人'),property('at','提出时间（UTC）','instant'),property('text','方案内容')]},
    {id:'support-event',label:'工单事件',properties:[property('sequence','提交顺序','number'),property('at','发生时间（UTC）','instant'),property('actor','执行人'),property('description','发生的事')]},
  ],collections:[],statements:[
    {id:'support-demo',text:'本地虚构样例，不连接真实工单系统；身份切换不是真实登录。',source:'support-policy'},
    {id:'confirmation-rule',text:'处理人提交方案后等待报修人确认；重新打开交回原处理人，不自动延长期限。',source:'support-policy'},
  ],relations:[],tasks:[]};
  const collection=(id,label,concept,records,by,direction='ascending')=>({id,label,concept,records,order:{by,direction,meaning:id==='events'?'按真实提交顺序排列。':'按业务字段 '+by+' 排列。'},coverage:{kind:'complete',asOf:state.updatedAt,description:'当前身份可以读取的全部'+label+'；不代表其他身份的私有记录。'},source:'support-state'});
  knowledge.collections=[
    collection('categories','问题分类','support-category',data.categories.map(c=>({id:c.id,label:c.label,values:{name:c.label}})),'name'),
    collection('tickets',actor.role==='dispatcher'?'团队工单':actor.role==='reporter'?'我的报修问题':'我承接的工单','support-ticket',data.tickets.map(t=>({id:t.id,label:t.title,values:{title:t.title,reporter:name(t.reporterId),category:state.categories.find(c=>c.id===t.categoryId).label,status:stateLabels[t.status],assignee:t.assigneeId,due:t.due,problem:t.problem,solution:t.solutions.at(-1)?.text??'',feedback:t.followups.at(-1)?.text??'',decision:t.declineReason}})),'title'),
    collection('solutions','解决方案记录','support-solution',data.tickets.flatMap(t=>t.solutions.map(s=>({id:s.id,values:{ticket:t.title,author:name(s.authorId),at:s.at,text:s.text}}))),'at','descending'),
    collection('events','操作记录','support-event',data.events.map(e=>({id:e.id,values:{sequence:e.revision,at:e.at,actor:name(e.actorId),description:e.description}})),'sequence','descending'),
  ];
  {
    knowledge.concepts.push({id:'support-person',label:'处理人员',properties:[property('name','人员姓名')]});
    knowledge.collections.push(collection('engineers','相关处理人员','support-person',data.engineers.map(a=>({id:a.id,label:a.label,values:{name:a.label}})),'name'));
  }
  // Lookup vocabularies support the user's tasks; they do not invent new tasks.
  for(const c of knowledge.collections.filter(c=>!['categories','engineers'].includes(c.id))){
    knowledge.tasks.push({id:'inspect-'+c.id,purpose:c.label,verb:'inspect',subject:c.id,fields:knowledge.concepts.find(x=>x.id===c.concept).properties.map(f=>f.id),context:['support-demo',...(c.id==='tickets'?['confirmation-rule']:[])],requires:[]});
    knowledge.relations.push({id:'scope-'+c.id,type:'qualifies',from:'support-demo',to:c.id});
  }
  const ref=(id,label,collection,candidates)=>({id,label,type:'reference',required:true,collection,candidates});
  const text=(id,label,minLength,maxLength)=>({id,label,type:'text',required:true,minLength,maxLength});
  const cmd=(id,purpose,input,eligible,reason,description)=>({id,purpose,input,constraints:id==='adjust-owner'?[{id:'different-owner',field:'engineer',message:'新的处理人必须与当前不同。',predicate:{op:'ne',left:{input:'engineer'},right:{input:'ticket',property:'assignee'}}}]:[],availability:{allowed:eligible,reason:eligible?reason:'当前没有可执行的目标对象。'},outcome:{code:id+'-completed',description}});
  const fresh=data.tickets.filter(t=>t.status==='new').map(t=>t.id),assigned=data.tickets.filter(t=>t.status==='assigned').map(t=>t.id),waiting=data.tickets.filter(t=>t.status==='awaiting-confirmation'&&t.reporterId===actor.id).map(t=>t.id);
  const staff=data.engineers.map(a=>a.id),ownWork=data.tickets.filter(t=>t.status==='assigned'&&t.assigneeId===actor.id).map(t=>t.id);
  const commands=[
    cmd('submit-report','提交报修问题',[ref('category','问题分类','categories',data.categories.map(c=>c.id)),text('title','问题标题',2,80),text('problem','问题描述',5,500)],true,'提交后等待调度员受理。','产生待分派工单，不自动指派人员。'),
    cmd('assign-work','分派处理任务',[ref('ticket','待分派工单','tickets',fresh),ref('engineer','处理人','engineers',staff),{id:'due',label:'完成期限',type:'date',required:true,notBefore:day(now),notAfter:addDays(day(now),14)}],!!fresh.length,'同时指定处理人和日级完成期限。','形成处理责任，等待处理人提出解决方案。'),
    cmd('decline-report','说明不受理原因',[ref('ticket','待受理工单','tickets',fresh),text('reason','原因',2,200)],!!fresh.length,'保留问题与不受理理由。','工单不予受理，并向报修人提供理由。'),
    cmd('adjust-owner','调整处理人',[ref('ticket','处理中工单','tickets',assigned),ref('engineer','新的处理人','engineers',staff)],!!assigned.length,'必须换到另一位处理人；服务端核对所选工单与人员组合。','转交处理责任，原定期限不变。'),
    cmd('submit-solution','提交解决方案',[ref('ticket','我承接的工单','tickets',ownWork),text('solution','解决方案',5,500)],!!ownWork.length,'提交后等待报修人确认，不能自行关闭。','保留方案并向报修人请求确认。'),
    cmd('confirm-solution','确认问题已解决',[ref('ticket','待我确认的工单','tickets',waiting)],!!waiting.length,'确认后结束此工单，保留方案与事件。','工单关闭，处理人不再承担本项责任。'),
    cmd('reopen-work','问题仍在，重新打开',[ref('ticket','待我确认的工单','tickets',waiting),text('feedback','仍存在的问题',5,500)],!!waiting.length,'重新打开交回原处理人，原期限不变。','保留补充问题，恢复原处理人的责任。'),
  ].filter(c=>commandRoles[c.id]===actor.role);
  const relationships=[];
  for(const t of data.tickets){
    if(t.status==='new')relationships.push({id:'intake-'+t.id,kind:'request',subject:subject(t),requester:person(t.reporterId),respondents:state.actors.filter(a=>a.role==='dispatcher').map(a=>person(a.id)),requestedAt:t.createdAt,description:t.problem+' 等待调度员指定处理人或说明不受理原因。'});
    if(t.status==='assigned'){
      if(actor.id===t.assigneeId)relationships.push({id:'work-'+t.id,kind:'responsibility',subject:subject(t),owner:person(t.assigneeId),due:{date:t.due,timeZone:'Asia/Shanghai'},description:'处理问题：'+t.problem+(t.followups.length?' 最新补充：'+t.followups.at(-1).text:'')});
      if(actor.id===t.reporterId)relationships.push({id:'await-work-'+t.id,kind:'request',subject:subject(t),requester:person(t.reporterId),respondents:[person(t.assigneeId)],requestedAt:t.createdAt,description:'已交由'+name(t.assigneeId)+'处理，原定完成日期 '+t.due+'。'});
    }
    if(t.status==='awaiting-confirmation')relationships.push({id:'confirmation-'+t.id,kind:'request',subject:subject(t),requester:person(t.assigneeId),respondents:[person(t.reporterId)],requestedAt:t.updatedAt,description:'解决方案：'+t.solutions.at(-1).text+' 请报修人确认，或说明仍存在的问题。'});
    if(t.status==='declined')relationships.push({id:'decline-'+t.id,kind:'decision',subject:subject(t),recipient:person(t.reporterId),outcome:'declined',reason:t.declineReason,decidedAt:t.updatedAt,description:'报修问题暂不受理，原始信息与理由均保留。'});
  }
  const model={version:'0.5',knowledge,actor:{id:actor.id,label:actor.label},revision:state.revision,commands,relationships};
  const verdict=validateModel(model);if(!verdict.ok)throw Error('Invalid support model: '+canonical(verdict.errors));return model;
}
export function execute(state,actorId,request,now=new Date().toISOString()){
  assertState(state);const started=beginCommand(state,actorId,request);if(started.replay)return started.replay;const {actor}=started;
  const role=Object.hasOwn(commandRoles,request.commandId)?commandRoles[request.commandId]:null;
  if(!role)throw new Rejection('UNKNOWN_COMMAND','未知业务操作。',400);if(actor.role!==role)throw new Rejection('FORBIDDEN','当前身份不能执行此操作。',403);
  const check=validateInputs(modelFor(state,actorId,now),request.commandId,request.inputs);if(!check.ok)throw new Rejection('INVALID_INPUT','请核对业务输入。',422,check.errors);
  const input=check.inputs,next=structuredClone(state);let ticket,description;
  if(request.commandId==='submit-report'){
    ticket={id:'ticket-'+crypto.randomUUID(),categoryId:input.category,reporterId:actorId,title:input.title,problem:input.problem,status:'new',assigneeId:null,due:null,declineReason:'',solutions:[],followups:[],createdAt:now,updatedAt:now};next.tickets.push(ticket);description='提交报修问题：'+ticket.title;
  }else{
    ticket=next.tickets.find(t=>t.id===input.ticket);if(!ticket)throw new Rejection('NOT_FOUND','工单不存在或不可操作。',404);
    if(request.commandId==='assign-work'){
      if(ticket.status!=='new')throw new Rejection('INVALID_STATE','只能分派待受理工单。',409);ticket.status='assigned';ticket.assigneeId=input.engineer;ticket.due=input.due;description='分派处理任务给'+next.actors.find(a=>a.id===input.engineer).label;
    }else if(request.commandId==='decline-report'){
      if(ticket.status!=='new')throw new Rejection('INVALID_STATE','只能拒绝尚未受理的工单。',409);ticket.status='declined';ticket.declineReason=input.reason;description='不予受理：'+input.reason;
    }else if(request.commandId==='adjust-owner'){
      if(ticket.status!=='assigned')throw new Rejection('INVALID_STATE','只能调整处理中的工单。',409);
      if(ticket.assigneeId===input.engineer)throw new Rejection('SAME_OWNER','请选择不同的处理人。',422,[{path:'engineer',message:'新的处理人必须与当前不同。'}]);
      ticket.assigneeId=input.engineer;description='调整处理人，保留原定期限';
    }else if(request.commandId==='submit-solution'){
      if(ticket.status!=='assigned'||ticket.assigneeId!==actorId)throw new Rejection('FORBIDDEN','只能解决自己承接的处理中工单。',403);
      ticket.solutions.push({id:'solution-'+crypto.randomUUID(),authorId:actorId,text:input.solution,at:now});ticket.status='awaiting-confirmation';description='提交解决方案，等待报修人确认';
    }else{
      if(ticket.status!=='awaiting-confirmation'||ticket.reporterId!==actorId)throw new Rejection('FORBIDDEN','只能确认或重新打开自己待确认的工单。',403);
      if(request.commandId==='confirm-solution'){ticket.status='closed';description='报修人确认已解决，关闭工单';}
      else{ticket.followups.push({id:'followup-'+crypto.randomUUID(),authorId:actorId,text:input.feedback,at:now});ticket.status='assigned';description='报修人重新打开，恢复原处理人责任';}
    }
    ticket.updatedAt=now;
  }
  const result=finishCommand(state,next,actorId,request,{record:ticket.id,description,event:{ticketId:ticket.id}},now);assertState(result.state);return result;
}
export const supportDomain={id:'support-tickets',defaultActor:'mei',policy:POLICY,initialState,assertState,execute,modelFor,snapshot,
  actorRoster:state=>state.actors.map(a=>({id:a.id,label:a.label+' · '+roleLabels[a.role]})),
};
