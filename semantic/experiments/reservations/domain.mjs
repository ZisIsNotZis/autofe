import fs from 'node:fs';
import crypto from 'node:crypto';
import {canonical} from '../../core.mjs';
import {validInstant,formatInstant} from '../../temporal.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {Rejection,beginCommand,finishCommand} from '../../workflow/protocol.mjs';
export const POLICY=fs.readFileSync(new URL('./POLICY.md',import.meta.url),'utf8');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const overlap=(a,b)=>Date.parse(a.start)<Date.parse(b.end)&&Date.parse(b.start)<Date.parse(a.end);
export function initialState(now=new Date().toISOString()){
  return {domain:'room-reservations',format:1,revision:0,createdAt:now,updatedAt:now,actors:[{id:'iris',label:'林澄'},{id:'rui',label:'许芮'}],rooms:[{id:'room-atlas',label:'远山',capacity:8,stepFree:true},{id:'room-lumen',label:'晨光',capacity:4,stepFree:false}],bookings:[],events:[],receipts:[]};
}
export function assertState(s){
  if(s?.domain!=='room-reservations'||s.format!==1||!Number.isSafeInteger(s.revision)||s.revision<0||['actors','rooms','bookings','events','receipts'].some(k=>!Array.isArray(s[k])))throw Error('Invalid reservation state');
  for(const key of ['actors','rooms','bookings','events'])if(new Set(s[key].map(x=>x.id)).size!==s[key].length)throw Error('Duplicate reservation identity');
  if(s.actors.some(a=>typeof a.id!=='string'||!a.id||typeof a.label!=='string'||!a.label.trim())||s.rooms.some(r=>typeof r.label!=='string'||!r.label.trim()||!Number.isSafeInteger(r.capacity)||r.capacity<1))throw Error('Invalid room or actor');
  for(const b of s.bookings)if(!s.rooms.some(r=>r.id===b.roomId)||!s.actors.some(a=>a.id===b.organizerId)||!['confirmed','cancelled'].includes(b.status)||typeof b.title!=='string'||!b.title.trim()||!validInstant(b.start)||!validInstant(b.end)||Date.parse(b.start)>=Date.parse(b.end))throw Error('Invalid booking facts');
  if(s.rooms.some(r=>r.stepFree!=null&&typeof r.stepFree!=='boolean'))throw Error('Invalid space access facts');
  for(const b of s.bookings)if(('attendees' in b||'needsStepFree' in b)&&(!Number.isSafeInteger(b.attendees)||b.attendees<1||typeof b.needsStepFree!=='boolean'))throw Error('Invalid booking use requirements');
  const active=s.bookings.filter(b=>b.status==='confirmed');
  for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++)if(active[i].roomId===active[j].roomId&&overlap(active[i],active[j]))throw Error('Overlapping confirmed bookings');
  if(s.events.length!==s.revision||s.receipts.length!==s.events.length||s.events.some((e,i)=>e.revision!==i+1||!s.bookings.some(b=>b.id===e.bookingId)||!s.actors.some(a=>a.id===e.actorId)))throw Error('Invalid reservation ledger');
  if(new Set(s.receipts.map(r=>r.actorId+':'+r.key)).size!==s.receipts.length)throw Error('Duplicate receipt key');
  for(const r of s.receipts)if(!s.events.some(e=>e.revision===r.receipt?.revision&&e.actorId===r.actorId&&e.bookingId===r.receipt?.record))throw Error('Receipt/event mismatch');
  return true;
}
export function snapshot(s,actorId){
  const actor=s.actors.find(a=>a.id===actorId);if(!actor)throw Error('Unknown reservation actor');
  const bookings=s.bookings.filter(b=>b.organizerId===actorId),ids=new Set(bookings.map(b=>b.id));
  return {domain:s.domain,revision:s.revision,updatedAt:s.updatedAt,actor,rooms:s.rooms,bookings,occupancy:s.bookings.filter(b=>b.status==='confirmed').map(b=>({id:'slot-'+b.id,roomId:b.roomId,start:b.start,end:b.end})),events:s.events.filter(e=>ids.has(e.bookingId))};
}
const p=(id,label,type='text',extra={})=>({id,label,type,...extra});
export function modelFor(s,actorId,now=new Date().toISOString(),origin='http://127.0.0.1:4178'){
  assertState(s);const data=snapshot(s,actorId),actor=data.actor;
  const room=id=>s.rooms.find(r=>r.id===id).label;
  const knowledge={version:'0.4',id:'shared-spaces',label:'共享空间预约',description:'选好适合人数和通行需求的空间与时间，直接确认预约；及时取消不再需要的时段。',sources:[
    {id:'reservation-state',url:origin+'/api/snapshot',sha256:hash(canonical(data)),retrievedAt:now,artifact:'reservation-session-snapshot.json',scope:'本人预约与事件，以及不含他人议题和姓名的空间占用。'},
    {id:'reservation-policy',url:origin+'/policy',sha256:hash(POLICY),retrievedAt:now,artifact:'reservations/POLICY.md',scope:'虚构的七日窗口共享空间预约规则，不保证真实场地可用。'},
  ],concepts:[
    {id:'space',label:'共享空间',properties:[p('name','空间名称'),p('capacity','可容纳人数','number',{unit:'人'}),p('step-free','支持无台阶通行','boolean')]},
    {id:'booking',label:'预约约定',properties:[p('title','用途'),p('room','空间','reference',{collection:'rooms'}),p('attendees','使用人数','number',{unit:'人'}),p('needs-step-free','需要无台阶通行','boolean'),p('start','开始时刻','instant'),p('end','结束时刻','instant'),p('status','约定状态')]},
    {id:'busy-period',label:'占用时段',properties:[p('room','空间','reference',{collection:'rooms'}),p('start','开始时刻','instant'),p('end','结束时刻','instant')]},
    {id:'reservation-event',label:'预约事件',properties:[p('sequence','提交顺序','number'),p('at','发生时刻','instant'),p('description','发生的事')]},
  ],collections:[],statements:[{id:'reservation-scope',text:'本地虚构业务。时段按实际时刻比较，首尾相接不算冲突；他人的用途与姓名不公开。',source:'reservation-policy'}],relations:[],tasks:[]};
  const collection=(id,label,concept,records,by)=>({id,label,concept,records,order:{by,direction:'ascending',meaning:by==='start'?'按预约开始的实际时刻排列。':'按业务字段 '+by+' 排列。'},coverage:{kind:'complete',asOf:s.updatedAt,description:'当前身份可读的全部'+label+'。'},source:'reservation-state'});
  knowledge.collections=[
    collection('rooms','空间资料','space',data.rooms.map(r=>({id:r.id,label:r.label,values:{name:r.label,capacity:r.capacity,'step-free':r.stepFree??null}})),'name'),
    collection('bookings','我的预约','booking',data.bookings.map(b=>({id:b.id,label:b.title+' · '+room(b.roomId),values:{title:b.title,room:b.roomId,attendees:b.attendees??null,'needs-step-free':b.needsStepFree??null,start:b.start,end:b.end,status:b.status==='cancelled'?'已取消':Date.parse(b.end)<=Date.parse(now)?'预约时段已结束':'已确认'}})),'start'),
    collection('occupancy','空间占用时段','busy-period',data.occupancy.map(b=>({id:b.id,label:room(b.roomId)+'占用时段',values:{room:b.roomId,start:b.start,end:b.end}})),'start'),
    collection('events','我的操作记录','reservation-event',data.events.map(e=>({id:e.id,label:e.description,values:{sequence:e.revision,at:e.at,description:e.description}})),'sequence'),
  ];
  for(const c of knowledge.collections){knowledge.tasks.push({id:'inspect-'+c.id,purpose:c.label,verb:'inspect',subject:c.id,fields:knowledge.concepts.find(x=>x.id===c.concept).properties.map(f=>f.id),context:['reservation-scope'],requires:[]});knowledge.relations.push({id:'scope-'+c.id,type:'qualifies',from:'reservation-scope',to:c.id});}
  const ref=(id,label,collection,candidates)=>({id,label,type:'reference',required:true,collection,candidates});
  const horizon=new Date(Date.parse(now)+7*86400000).toISOString(),instant=(id,label)=>({id,label,type:'instant',required:true,notBefore:now,notAfter:horizon});
  const cancellable=data.bookings.filter(b=>b.status==='confirmed'&&Date.parse(b.start)>Date.parse(now)).map(b=>b.id);
  const commands=[
    {id:'reserve-space',purpose:'预约一个空间',input:[ref('room','使用空间','rooms',data.rooms.map(r=>r.id)),{id:'attendees',label:'使用人数',type:'number',required:true,min:1,max:Math.max(1,...data.rooms.map(r=>r.capacity)),integer:true,unit:'人'},{id:'needs-step-free',label:'需要无台阶通行',type:'boolean',required:true},{id:'title',label:'预约用途',type:'text',required:true,minLength:2,maxLength:100},instant('start','开始时刻'),instant('end','结束时刻')],constraints:[{id:'room-capacity',field:'room',message:'人数不能超过所选空间容量。',predicate:{op:'lte',left:{input:'attendees'},right:{input:'room',property:'capacity'}}},{id:'access-required',field:'room',message:'有无台阶通行需求时，空间必须明确支持。',predicate:{op:'any',args:[{op:'eq',left:{input:'needs-step-free'},right:{literal:{type:'boolean',value:false}}},{op:'eq',left:{input:'room',property:'step-free'},right:{literal:{type:'boolean',value:true}}}]}},{id:'positive-interval',field:'end',message:'结束时刻必须晚于开始时刻。',predicate:{op:'lt',left:{input:'start'},right:{input:'end'}}}],availability:{allowed:true,reason:'提交时再次核对占用；同一时段不会重复预约。'},outcome:{code:'reservation-confirmed',description:'确认预约并保留所选空间和精确时段。'}},
    {id:'cancel-reservation',purpose:'取消此预约',input:[ref('booking','预约约定','bookings',cancellable)],constraints:[],availability:{allowed:!!cancellable.length,reason:cancellable.length?'开始前可以取消，时段将立即释放。':'当前没有可取消的本人预约。'},outcome:{code:'reservation-cancelled',description:'取消预约并释放时段，原约定与记录仍保留。'}},
  ];
  const relationships=data.bookings.filter(b=>b.status==='confirmed'&&Date.parse(b.end)>Date.parse(now)).map(b=>({id:'commitment-'+b.id,kind:'responsibility',subject:{collection:'bookings',record:b.id,label:b.title+' · '+room(b.roomId)},owner:{id:actor.id,label:actor.label},due:{instant:b.end},description:'约定从 '+formatInstant(b.start)+' 至 '+formatInstant(b.end)+' 使用'+room(b.roomId)+'。不再需要时，请在开始前取消。'}));
  const model={version:'0.6',knowledge,actor:{id:actor.id,label:actor.label},revision:s.revision,commands,relationships};const verdict=validateModel(model);if(!verdict.ok)throw Error('Invalid reservation model: '+canonical(verdict.errors));return model;
}
export function execute(s,actorId,envelope,now=new Date().toISOString()){
  assertState(s);const started=beginCommand(s,actorId,envelope);if(started.replay)return started.replay;
  if(!['reserve-space','cancel-reservation'].includes(envelope.commandId))throw new Rejection('UNKNOWN_COMMAND','未知预约操作。',400);
  const checked=validateInputs(modelFor(s,actorId,now),envelope.commandId,envelope.inputs);if(!checked.ok)throw new Rejection('INVALID_INPUT','请核对预约条件。',422,checked.errors);
  const i=checked.inputs,next=structuredClone(s);let booking,description;
  if(envelope.commandId==='reserve-space'){
    if(s.bookings.some(b=>b.status==='confirmed'&&b.roomId===i.room&&overlap(b,i)))throw new Rejection('ROOM_OCCUPIED','该空间在此时段已有预约，请选择其他时段或空间。',409,[{path:'start',message:'此时段与已确认预约重叠，请查看空间占用。'}]);
    booking={id:'booking-'+crypto.randomUUID(),roomId:i.room,organizerId:actorId,title:i.title,attendees:i.attendees,needsStepFree:i['needs-step-free'],start:i.start,end:i.end,status:'confirmed',createdAt:now,updatedAt:now};next.bookings.push(booking);description='已确认预约：'+booking.title;
  }else{
    booking=next.bookings.find(b=>b.id===i.booking);if(!booking||booking.organizerId!==actorId||booking.status!=='confirmed'||Date.parse(booking.start)<=Date.parse(now))throw new Rejection('FORBIDDEN','只能在开始前取消自己的有效预约。',403);
    booking.status='cancelled';booking.updatedAt=now;description='已取消预约并释放时段：'+booking.title;
  }
  const result=finishCommand(s,next,actorId,envelope,{record:booking.id,description,event:{bookingId:booking.id}},now);assertState(result.state);return result;
}
export const reservationDomain={id:'room-reservations',defaultActor:'iris',policy:POLICY,initialState,assertState,execute,modelFor,snapshot,actorRoster:s=>s.actors.map(a=>({id:a.id,label:a.label}))};
