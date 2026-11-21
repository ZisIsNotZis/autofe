// Closed, typed business predicates; no source evaluation or UI vocabulary.
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const unknown=Symbol('unknown');
const comparisons=['eq','ne','lt','lte','gt','gte'];
export function validateConstraints(knowledge,command){
  const errors=[],fail=message=>errors.push(message);
  if(!Array.isArray(command.constraints))return ['constraints must be an array'];
  const operand=node=>{
    if(!obj(node)||typeof node.input!=='string'||Object.keys(node).some(k=>!['input','property'].includes(k))){fail('invalid operand');return null;}
    const input=command.input.find(f=>f.id===node.input);if(!input){fail('unresolved input');return null;}
    if(Object.hasOwn(node,'property')){
      const c=knowledge.collections.find(c=>c.id===input.collection),f=knowledge.concepts.find(f=>f.id===c?.concept)?.properties.find(f=>f.id===node.property);
      if(input.type!=='reference'||!f){fail('unresolved reference property');return null;}return f;
    }return input;
  };
  const predicate=(p,depth=0)=>{
    if(depth>16||!obj(p)){fail('invalid predicate or nesting limit');return;}
    if(comparisons.includes(p.op)){
      if(Object.keys(p).sort().join(',')!=='left,op,right'){fail('comparison keys');return;}
      const a=operand(p.left),b=operand(p.right);if(!a||!b)return;
      if(a.type!==b.type||(a.type==='reference'&&a.collection!==b.collection)||(a.unit??'')!==(b.unit??''))fail('incompatible operand types, reference targets or units');
      if(!['eq','ne'].includes(p.op)&&!['number','date','instant'].includes(a.type))fail('ordering requires number, date or instant');
    }else if(['all','any'].includes(p.op)){
      if(Object.keys(p).sort().join(',')!=='args,op'||!Array.isArray(p.args)||!p.args.length){fail('invalid logical arguments');return;}p.args.forEach(x=>predicate(x,depth+1));
    }else if(p.op==='not'){
      if(Object.keys(p).sort().join(',')!=='arg,op'){fail('invalid negation');return;}predicate(p.arg,depth+1);
    }else fail('unsupported predicate');
  };
  const ids=new Set();
  for(const rule of command.constraints){
    if(!obj(rule)||Object.keys(rule).sort().join(',')!=='field,id,message,predicate'||typeof rule.id!=='string'||!rule.id.trim()||ids.has(rule.id)||typeof rule.message!=='string'||!rule.message.trim()||!command.input.some(f=>f.id===rule.field)){fail('invalid constraint identity, message or field');continue;}
    ids.add(rule.id);predicate(rule.predicate);
  }
  return errors;
}
export function evaluatePredicate(knowledge,command,predicate,inputs){
  const operand=node=>{
    const input=command.input.find(f=>f.id===node.input),value=inputs[node.input];
    if(value===undefined||value===''||value===null)return unknown;
    if(input.type==='reference'&&!input.candidates.includes(value))return unknown;
    if(Object.hasOwn(node,'property')){
      const c=knowledge.collections.find(c=>c.id===input.collection),record=c?.records.find(r=>r.id===value),v=record?.values[node.property];
      const f=knowledge.concepts.find(f=>f.id===c?.concept)?.properties.find(f=>f.id===node.property);
      return v===null||v===undefined?unknown:f?.type==='instant'?Date.parse(v):v;
    }
    return input.type==='instant'?Date.parse(value):value;
  };
  const run=p=>{
    if(p.op==='not'){const v=run(p.arg);return v===null?null:!v;}
    if(['all','any'].includes(p.op)){
      const vs=p.args.map(run);return p.op==='all'?vs.includes(false)?false:vs.includes(null)?null:true:vs.includes(true)?true:vs.includes(null)?null:false;
    }
    const a=operand(p.left),b=operand(p.right);if(a===unknown||b===unknown)return null;
    switch(p.op){case'eq':return a===b;case'ne':return a!==b;case'lt':return a<b;case'lte':return a<=b;case'gt':return a>b;case'gte':return a>=b;default:throw Error('Unsupported predicate');}
  };
  return run(predicate);
}
export function eligibleCandidates(model,command,field,inputs={}){
  return field.candidates.filter(id=>(command.constraints??[]).every(r=>evaluatePredicate(model.knowledge,command,r.predicate,{...inputs,[field.id]:id})!==false));
}
