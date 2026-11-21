// Business calendar values, independent of a rendering target or domain adapter.
export const day=now=>{
  const p=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  return p.year+'-'+p.month+'-'+p.day;
};
export function addDays(value,n){const d=new Date(value+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
