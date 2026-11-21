// Platform-neutral semantic kernel. No DOM, filesystem, layout or network imports.
export const VERSION = '0.4';
export const VERBS = ['lookup', 'compare', 'inspect', 'understand'];
export const RELATIONS = ['explains', 'supports', 'qualifies', 'contrasts'];
import {validInstant,validDate} from './temporal.mjs';
export const validScalar=(type,value)=>type==='number'?typeof value==='number'&&Number.isFinite(value):type==='boolean'?typeof value==='boolean':type==='instant'?validInstant(value):type==='date'?validDate(value):['text','reference'].includes(type)&&typeof value==='string';
const TYPES = ['text', 'number', 'boolean', 'date', 'instant', 'reference'];
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const stable = x => Array.isArray(x) ? x.map(stable) : plain(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, stable(x[k])])) : x;
export const canonical = x => JSON.stringify(stable(x));

function contentScope(model,task){
  const content=new Set([...model.statements,...model.collections].map(s=>s.id)),relevant=new Set([task.subject,task.id,...task.context]),unsupported=new Set();let changed=true;
  while(changed){changed=false;for(const relation of model.relations){
    const incoming=relevant.has(relation.to),contrast=relation.type==='contrasts'&&relevant.has(relation.from);
    if(!incoming&&!contrast)continue;
    if(![relation.from,relation.to].every(id=>content.has(id)||id===task.id))unsupported.add(relation.id);
    const other=incoming?relation.from:relation.to;if(content.has(other)&&!relevant.has(other)){relevant.add(other);changed=true;}
  }}
  return {relevant,unsupported};
}

export function validate(model) {
  try { return validateModel(model); }
  catch { return {ok:false,errors:[{path:'$',message:'malformed nested semantic structure'}]}; }
}
function validateModel(model) {
  const errors = [], ids = new Map();
  const fail = (path, message) => errors.push({path, message});
  const shape = (x, path, required, optional = []) => {
    if (!plain(x)) { fail(path, 'expected object'); return false; }
    for (const k of required) if (!(k in x)) fail(path + '.' + k, 'required');
    for (const k of Object.keys(x)) if (![...required, ...optional].includes(k)) fail(path + '.' + k, 'unknown key');
    return true;
  };
  const text = (x, p) => { if (typeof x !== 'string' || !x.trim()) fail(p, 'expected nonempty text'); };
  const list = (x, p) => { if (!Array.isArray(x)) { fail(p, 'expected array'); return []; } return x; };
  const identify = (x, p, kind) => {
    text(x.id, p + '.id');
    if (typeof x.id === 'string') {
      if (!/^[a-z][a-z0-9-]*$/.test(x.id)) fail(p + '.id', 'expected stable lowercase identifier');
      if (ids.has(x.id)) fail(p + '.id', 'duplicate identity');
      ids.set(x.id, {kind, node:x});
    }
  };
  const ref = (id, p, kind) => { if (!ids.has(id) || (kind && ids.get(id).kind !== kind)) fail(p, 'unresolved ' + (kind ?? 'semantic') + ' reference: ' + id); };
  if (!shape(model, '$', ['version', 'id', 'label', 'description', 'sources', 'concepts', 'collections', 'statements', 'relations', 'tasks'])) return {ok:false, errors};
  if (!['0.2','0.3',VERSION].includes(model.version)) fail('$.version', 'unsupported version');
  identify(model, '$', 'model'); text(model.label, '$.label'); text(model.description, '$.description');
  const sources = list(model.sources, '$.sources');
  for (const [i,s] of sources.entries()) {
    const p = '$.sources[' + i + ']';
    if (!shape(s,p,['id','url','sha256','retrievedAt','artifact','scope'])) continue;
    identify(s,p,'source'); text(s.scope,p+'.scope'); text(s.artifact,p+'.artifact');
    try { if (!['http:', 'https:'].includes(new URL(s.url).protocol)) throw Error(); } catch { fail(p+'.url','expected HTTP source'); }
    if (!/^[a-f0-9]{64}$/.test(s.sha256)) fail(p+'.sha256','expected SHA-256');
    if (model.version!=='0.2'?!validInstant(s.retrievedAt):!Number.isFinite(Date.parse(s.retrievedAt))) fail(p+'.retrievedAt','expected instant');
  }
  const concepts = list(model.concepts,'$.concepts');
  for (const [i,c] of concepts.entries()) {
    const p = '$.concepts['+i+']';
    if (!shape(c,p,['id','label','properties'])) continue;
    identify(c,p,'concept'); text(c.label,p+'.label');
    const local = new Set();
    for (const [j,f] of list(c.properties,p+'.properties').entries()) {
      const q=p+'.properties['+j+']';
      if (!shape(f,q,['id','label','type',...(f.type==='reference'?['collection']:[])],['unit','description'])) continue;
      text(f.id,q+'.id'); text(f.label,q+'.label');
      if (local.has(f.id)) fail(q+'.id','duplicate property'); local.add(f.id);
      if (!TYPES.includes(f.type) || (f.type==='boolean'&&model.version!=='0.4')) fail(q+'.type','unsupported value type');
      if(model.version==='0.4'&&'unit' in f&&f.type!=='number')fail(q+'.unit','only quantities have units');
      if (f.type==='reference'&&model.version==='0.2') fail(q+'.type','reference facts require knowledge 0.3');
      if (f.type!=='reference'&&'collection' in f) fail(q+'.collection','only references have a target collection');
      if ('unit' in f) text(f.unit,q+'.unit'); if ('description' in f) text(f.description,q+'.description');
    }
  }
  const collections = list(model.collections,'$.collections');
  for (const [i,c] of collections.entries()) {
    const p='$.collections['+i+']';
    if (!shape(c,p,['id','label','concept','records','order','coverage','source'])) continue;
    identify(c,p,'collection'); text(c.label,p+'.label'); ref(c.concept,p+'.concept','concept'); ref(c.source,p+'.source','source');
    const concept=ids.get(c.concept)?.node, fields=concept?.properties ?? [];
    if (shape(c.order,p+'.order',['by','direction','meaning'])) {
      if (!fields.some(f=>f.id===c.order.by)) fail(p+'.order.by','unknown property');
      if (!['ascending','descending'].includes(c.order.direction)) fail(p+'.order.direction','unsupported ordering');
      text(c.order.meaning,p+'.order.meaning');
    }
    if (shape(c.coverage,p+'.coverage',['kind','asOf','description'])) {
      if (!['complete','snapshot','partial'].includes(c.coverage.kind)) fail(p+'.coverage.kind','unsupported coverage');
      if (model.version!=='0.2'?!validInstant(c.coverage.asOf):!Number.isFinite(Date.parse(c.coverage.asOf))) fail(p+'.coverage.asOf','expected instant');
      text(c.coverage.description,p+'.coverage.description');
    }
    const recordIds=new Set();
    for (const [j,r] of list(c.records,p+'.records').entries()) {
      const q=p+'.records['+j+']';
      if (!shape(r,q,['id','values'],model.version!=='0.2'?['label']:[])) continue;
      if('label' in r)text(r.label,q+'.label');
      if(model.version!=='0.2'){
        // A business record is identified inside its declared collection. It is
        // not a schema symbol and need not be renamed to an engine slug.
        if(typeof r.id!=='string'||!r.id.trim()||r.id!==r.id.trim()||/[\u0000-\u001f\u007f]/.test(r.id))fail(q+'.id','nonempty opaque record identity without controls or surrounding whitespace required');
        if(recordIds.has(r.id))fail(q+'.id','duplicate identity in collection');recordIds.add(r.id);
      }else identify(r,q,'record');
      if (!shape(r.values,q+'.values',fields.map(f=>f.id))) continue;
      for (const f of fields) {
        const v=r.values[f.id];
        if (v === null) continue; // unknown is distinct from zero and empty text
        if (f.type==='number' ? typeof v!=='number'||!Number.isFinite(v) : f.type==='boolean'?typeof v!=='boolean':typeof v!=='string') fail(q+'.values.'+f.id,'value type mismatch');
        if (f.type==='date' && (typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)) fail(q+'.values.'+f.id,'expected date');
        if (f.type==='instant' && (model.version!=='0.2'?!validInstant(v):!Number.isFinite(Date.parse(v)))) fail(q+'.values.'+f.id,'expected instant');
      }
    }
  }
  // Resolve after every collection exists, so forward references are valid.
  for(const concept of concepts)for(const f of concept.properties??[])if(f.type==='reference'){
    const target=collections.find(c=>c.id===f.collection);
    if(!target)fail('reference:'+concept.id+'.'+f.id,'unresolved target collection');
    for(const c of collections.filter(c=>c.concept===concept.id))for(const r of c.records??[]){
      const value=r.values?.[f.id];if(value===null)continue;
      const record=target?.records.find(x=>x.id===value);
      if(!record||typeof record.label!=='string'||!record.label.trim())fail('record:'+r.id+'.'+f.id,'unresolved or unnamed reference identity');
    }
  }
  const statements=list(model.statements,'$.statements');
  for (const [i,s] of statements.entries()) {
    const p='$.statements['+i+']';
    if (!shape(s,p,['id','text','source'],model.version!=='0.2'?['label']:[])) continue;
    if('label' in s)text(s.label,p+'.label');
    identify(s,p,'statement'); text(s.text,p+'.text'); ref(s.source,p+'.source','source');
  }
  const tasks=list(model.tasks,'$.tasks');
  if (!tasks.length) fail('$.tasks','at least one task required');
  for (const [i,t] of tasks.entries()) {
    const p='$.tasks['+i+']';
    if (!shape(t,p,['id','purpose','verb','subject','fields','context','requires'])) continue;
    identify(t,p,'task'); text(t.purpose,p+'.purpose');
    if (!VERBS.includes(t.verb)) fail(p+'.verb','unsupported task verb');
    const discourse=model.version!=='0.2'&&ids.get(t.subject)?.kind==='statement';
    ref(t.subject,p+'.subject',discourse?'statement':'collection');
    if(discourse&&t.verb!=='understand')fail(p+'.verb','statement subjects require an understanding task');
    const c=ids.get(t.subject)?.node, fields=ids.get(c?.concept)?.node?.properties ?? [];
    const selected=list(t.fields,p+'.fields');
    if (discourse?selected.length!==0:!selected.length||new Set(selected).size!==selected.length) fail(p+'.fields',discourse?'statement tasks have no record properties':'expected nonempty unique property references');
    for (const f of selected) if (!fields.some(x=>x.id===f)) fail(p+'.fields','unknown property: '+f);
    for (const s of list(t.context,p+'.context')) ref(s,p+'.context','statement');
    list(t.requires,p+'.requires');
  }
  for (const t of tasks.filter(plain)) for (const r of Array.isArray(t.requires)?t.requires:[]) ref(r,'task:'+t.id+'.requires','task');
  const visited=new Set(), active=new Set();
  const visit=t=>{
    if (active.has(t.id)) { fail('task:'+t.id+'.requires','cyclic task dependency'); return; }
    if (visited.has(t.id)) return; active.add(t.id);
    for (const id of Array.isArray(t.requires)?t.requires:[]) if (ids.get(id)?.kind==='task') visit(ids.get(id).node);
    active.delete(t.id); visited.add(t.id);
  };
  tasks.filter(t=>plain(t)&&t.id).forEach(visit);
  for (const [i,r] of list(model.relations,'$.relations').entries()) {
    const p='$.relations['+i+']';
    if (!shape(r,p,['id','type','from','to'])) continue;
    identify(r,p,'relation');
    if (!RELATIONS.includes(r.type)) fail(p+'.type','unsupported relation');
    for (const end of ['from','to']) if (!['statement','collection','task'].includes(ids.get(r[end])?.kind)) fail(p+'.'+end,'relation endpoint must be a statement, collection or task');
    if (r.from===r.to) fail(p,'self relation');
  }
  for(const task of tasks)if(model.version!=='0.2'){
    const scope=contentScope(model,task);if(scope.unsupported.size)fail('task:'+task.id+'.subject','related task definitions are not task results; unsupported task relationships: '+[...scope.unsupported].join(', '));
    if(ids.get(task.subject)?.kind==='collection'&&collections.some(c=>c.id!==task.subject&&scope.relevant.has(c.id)))fail('task:'+task.id+'.subject','a fact query has one collection subject; combine distinct evidence in an understanding task');
  }
  return {ok:errors.length===0, errors};
}

// Compile one fact collection, independently of its presentation or rhetorical role.
function compileFacts(model,task,collection,selected,query={}) {
  const concept=model.concepts.find(c=>c.id===collection.concept);
  for(const k of Object.keys(query))if(!selected.includes(k))throw Error('Unknown query property: '+k);
  const fields=selected.map(id=>concept.properties.find(f=>f.id===id));
  const records=collection.records.filter(r=>Object.entries(query).every(([k,v])=>{
    if(!['string','number',...(model.version==='0.4'?['boolean']:[])].includes(typeof v))throw Error('Query requires scalar values');
    const f=fields.find(f=>f.id===k),value=r.values[k];
    const target=f.type==='reference'?model.collections.find(c=>c.id===f.collection)?.records.find(r=>r.id===value):null;
    return [value,target?.label].filter(v=>v!==null&&v!==undefined).some(x=>String(x).toLocaleLowerCase('en').includes(String(v).toLocaleLowerCase('en')));
  })).slice().sort((a,b)=>{
    const field=concept.properties.find(f=>f.id===collection.order.by),normalize=v=>v!==null&&field.type==='instant'?Date.parse(v):v;
    const x=normalize(a.values[collection.order.by]),y=normalize(b.values[collection.order.by]);
    const d=x===y?0:x===null?1:y===null?-1:x<y?-1:1;
    return d*(collection.order.direction==='ascending'?1:-1)||a.id.localeCompare(b.id,'en');
  });
  const targets=model.collections.filter(c=>fields.some(f=>f.type==='reference'&&f.collection===c.id));
  const references=targets.flatMap(c=>c.records.filter(r=>records.some(record=>fields.some(f=>f.collection===c.id&&record.values[f.id]===r.id))).map(r=>({collection:c.id,record:r.id,label:r.label})));
  const sourceIds=new Set([collection.source,...targets.map(c=>c.source)]);
  return {model:model.id,task,collection:{id:collection.id,label:collection.label,order:collection.order,coverage:collection.coverage,total:collection.records.length},fields,records:records.map(r=>({id:r.id,values:Object.fromEntries(fields.map(f=>[f.id,r.values[f.id]]))})),...(fields.some(f=>f.type==='reference')?{references}:{}),statements:[],relations:[],sources:model.sources.filter(s=>sourceIds.has(s.id)),query:{...query}};
}
export function compile(model, taskId, query={}) {
  const verdict=validate(model);if(!verdict.ok)throw Error('Invalid semantic model: '+canonical(verdict.errors));
  const task=model.tasks.find(t=>t.id===taskId);if(!task)throw Error('Unknown task: '+taskId);
  if(!plain(query))throw Error('Query must be an object');
  const discourse=model.statements.some(s=>s.id===task.subject);
  let relevant;
  if(model.version!=='0.2')relevant=contentScope(model,task).relevant;
  else{
    relevant=new Set([task.id,task.subject,...task.context]);let changed=true;
    while(changed){changed=false;for(const r of model.relations)if(relevant.has(r.from)||relevant.has(r.to))for(const id of [r.from,r.to])if(!relevant.has(id)){relevant.add(id);changed=true;}}
  }
  const statements=model.statements.filter(s=>relevant.has(s.id)),relations=model.relations.filter(r=>relevant.has(r.from)&&relevant.has(r.to));
  if(discourse){
    if(Object.keys(query).length)throw Error('Statement understanding has no record query');
    const evidence=model.collections.filter(c=>relevant.has(c.id)).map(c=>compileFacts(model,task,c,model.concepts.find(x=>x.id===c.concept).properties.map(f=>f.id)));
    const sourceIds=new Set([...statements.map(s=>s.source),...evidence.flatMap(p=>p.sources.map(s=>s.id))]);
    return {kind:'discourse',model:model.id,task,focus:task.subject,statements,relations,...(evidence.length?{evidence}:{}),sources:model.sources.filter(s=>sourceIds.has(s.id)),query:{}};
  }
  const collection=model.collections.find(c=>c.id===task.subject),plan=compileFacts(model,task,collection,task.fields,query);
  const sourceIds=new Set([...plan.sources.map(s=>s.id),...statements.map(s=>s.source)]);
  return {...plan,statements,relations,sources:model.sources.filter(s=>sourceIds.has(s.id))};
}

export function referenceLabel(plan,field,value){return plan.references?.find(r=>r.collection===field.collection&&r.record===value)?.label;}
export function knowledgeReferences(knowledge){return {references:knowledge.collections.flatMap(c=>c.records.map(r=>({collection:c.id,record:r.id,label:r.label}))) };}

// Obligations carry ownership, types, order, qualification and provenance, not component names.
export function obligations(plan) {
  if(plan.kind==='discourse'){
    const byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
    return {model:plan.model,task:plan.task,focus:plan.focus,...(plan.evidence?.length?{evidence:plan.evidence.map(obligations).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'))}:{}),statements:byId(plan.statements),relations:byId(plan.relations),sources:byId(plan.sources),query:plan.query};
  }
  return {
    model:plan.model,task:plan.task,collection:plan.collection,fields:plan.fields,
    facts:plan.records.flatMap(r=>plan.fields.map(f=>({record:r.id,property:f.id,type:f.type,value:r.values[f.id],...(f.type==='reference'&&r.values[f.id]!==null?{label:referenceLabel(plan,f,r.values[f.id])}:{})}))),
    recordOrder:plan.records.map(r=>r.id),statements:plan.statements,relations:plan.relations,sources:plan.sources,query:plan.query,
  };
}

export function verify(expected, observed) {
  const errors=[];
  const check=(name,a,b)=>{if(canonical(a)!==canonical(b))errors.push({path:name,message:'semantic obligation mismatch'});};
  for(const key of Object.keys(expected)) check(key,expected[key],observed?.[key]);
  if (plain(observed)) for(const k of Object.keys(observed)) if(!(k in expected)) errors.push({path:k,message:'unexpected obligation'});
  return {ok:errors.length===0,errors};
}
