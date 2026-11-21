// Explicit precision. Calendar dates never acquire an invented midnight instant.
export const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function validInstant(value){
  if(typeof value!=='string')return false;
  const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  return !!m&&validDate(m[1])&&+m[2]<24&&+m[3]<60&&+m[4]<60&&m[5]!=='-00:00'&&(m[5]==='Z'||(+m[5].slice(1,3)<24&&+m[5].slice(4)<60))&&Number.isFinite(Date.parse(value));
}
export function validZone(zone){try{if(typeof zone!=='string'||!zone.trim())return false;new Intl.DateTimeFormat('en',{timeZone:zone});return true;}catch{return false;}}
export function validDeadline(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const keys=Object.keys(value).sort().join(',');
  return keys==='instant'?validInstant(value.instant):keys==='date,timeZone'&&validDate(value.date)&&validZone(value.timeZone);
}
export const deadlineText=value=>typeof value==='string'?value:value.instant??value.date+' · '+value.timeZone;
export function formatInstant(value){
  if(!validInstant(value))throw Error('Invalid instant');
  const [date,time]=value.split('T'),zone=/(Z|[+-]\d{2}:\d{2})$/.exec(time)[0];
  const clock=time.slice(0,-zone.length).replace(/:00$/,'');
  return date+' '+clock+' UTC'+(zone==='Z'?'':zone);
}
export const deadlineDisplay=value=>typeof value==='object'&&value.instant?formatInstant(value.instant):deadlineText(value);
export function calendarDate(now,timeZone){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
export function describeDeadline(value,now){
  const d=typeof value==='string'?{date:value,timeZone:'Asia/Shanghai'}:value;
  if(!validDeadline(d)||!validInstant(now))throw Error('Invalid deadline or observation instant');
  if(d.instant){
    const delta=Date.parse(d.instant)-Date.parse(now),seconds=Math.ceil(Math.abs(delta)/1000);
    const duration=seconds<60?seconds+' 秒':Math.ceil(seconds/60)+' 分钟';
    return {label:delta<0?'已逾期 '+duration:delta===0?'现在到期':'还有 '+duration,overdue:delta<0,text:d.instant,precision:'instant'};
  }
  const days=Math.round((Date.parse(d.date)-Date.parse(calendarDate(now,d.timeZone)))/86400000);
  return {label:days<0?'已超过约定日期 '+Math.abs(days)+' 天':days===0?'今天到期':'还有 '+days+' 天',overdue:days<0,text:deadlineText(value),precision:'date'};
}
// Explicit policy: timed commitments first, then calendar commitments. No invented
// UTC midnight is used to compare deadlines with different precision or zones.
export const deadlineOrder=value=>typeof value==='string'?'1:'+value:value?.instant?'0:'+new Date(value.instant).toISOString():value?.date?'1:'+value.date+':'+value.timeZone:undefined;
