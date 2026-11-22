// Platform-neutral semantic kernel. No DOM, filesystem, layout or network imports.
export const VERSION = '0.5';
export const VERBS = ['lookup', 'compare', 'inspect', 'understand'];
export const RELATIONS = ['explains', 'supports', 'qualifies', 'contrasts'];
import {validInstant,validDate} from './temporal.mjs';
export const validScalar=(type,value)=>type==='number'?typeof value==='number'&&Number.isFinite(value):type==='boolean'?typeof value==='boolean':type==='instant'?validInstant(value):type==='date'?validDate(value):['text','reference'].includes(type)&&typeof value==='string';
export function validHandoffTarget(value){
  if(typeof value!=='string'||/[\u0000-\u0020\u007f]/.test(value))return false;
  try{
    const uri=new URL(value);
    if(['http:','https:'].includes(uri.protocol))return !uri.username&&!uri.password;
    // Deliberately limited RFC 6068 profile: one simple ASCII recipient,
    // no prefilled headers/body, quoted addresses or internationalization.
    if(uri.protocol!=='mailto:'||uri.search||uri.hash)return false;
    return /^mailto:[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/i.test(value);
  }catch{return false;}
}
const TYPES = ['text', 'number', 'boolean', 'date', 'instant', 'reference', 'span'];
// A span is a bounded quantity: the business fact "pay in this band" is one value,
// not two independent numbers that a reader must combine by hand.
// #1773: a third shape, because a source can state a band that STARTS strictly above a figure:
// GOV.UK's top NI band is "Over $967 a week", and the band below it states $967 as ITS inclusive
// upper end. Spelling that as {from:967,open:true} put $967 in both bands (measured on the engine),
// and spelling it as {from:967.01,...} would invent a penny the source never wrote. `above` is
// therefore its own state: "more than this figure", lower end excluded by construction.
const finite = x => typeof x === 'number' && Number.isFinite(x);
const validSpan = value => {
  if (!plain(value)) return false;
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'from,to') return finite(value.from) && finite(value.to) && value.to >= value.from;
  if (keys === 'from,open') return value.open === true && finite(value.from);
  if (keys === 'above') return finite(value.above);
  return false;
};
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const stable = x => {if(typeof x==='number'&&!Number.isFinite(x))throw Error('Semantic numbers must be finite');return Array.isArray(x) ? x.map(stable) : plain(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, stable(x[k])])) : x;};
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
  if (!shape(model, '$', ['version', 'id', 'label', 'description', 'sources', 'concepts', 'collections', 'statements', 'relations', 'tasks',...(model.version==='0.5'?['assets','actions']:[])])) return {ok:false, errors};
  if (!['0.2','0.3','0.4',VERSION].includes(model.version)) fail('$.version', 'unsupported version');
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
      if (!TYPES.includes(f.type) || (f.type==='boolean'&&!['0.4','0.5'].includes(model.version))) fail(q+'.type','unsupported value type');
      if(['0.4','0.5'].includes(model.version)&&'unit' in f&&!['number','span'].includes(f.type))fail(q+'.unit','only quantities have units');
      // A span without a unit cannot be compared to a pay figure; the unit is part of the fact.
      if(f.type==='span'&&model.version!==VERSION)fail(q+'.type','span facts require knowledge 0.5');
      if(f.type==='span'&&!('unit' in f))fail(q+'.unit','span properties require a unit');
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
    if(model.version==='0.5'&&c.order?.kind==='unordered')shape(c.order,p+'.order',['kind']);
    else if (shape(c.order,p+'.order',['by','direction','meaning'])) {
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
        if (f.type==='number' ? typeof v!=='number'||!Number.isFinite(v) : f.type==='boolean'?typeof v!=='boolean':f.type==='span'?!plain(v):typeof v!=='string') fail(q+'.values.'+f.id,'value type mismatch');
        if (f.type==='date' && (typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)) fail(q+'.values.'+f.id,'expected date');
        if (f.type==='instant' && (model.version!=='0.2'?!validInstant(v):!Number.isFinite(Date.parse(v)))) fail(q+'.values.'+f.id,'expected instant');
        // An open top band must not be spelled null: null already means unknown here.
        if (f.type==='span' && !validSpan(v)) fail(q+'.values.'+f.id,'expected a finite span {from,to}, {from,open:true} or {above}');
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
  if(model.version==='0.5'){
    const subject=(value,p)=>{
      if(plain(value)&&Object.keys(value).sort().join(',')==='collection,record'){
        ref(value.collection,p+'.collection','collection');
        if(!model.collections.find(c=>c.id===value.collection)?.records.some(r=>r.id===value.record))fail(p+'.record','unresolved collection-scoped record subject');return;
      }
      if(!plain(value)||Object.keys(value).length!==1||!['statement','task'].includes(Object.keys(value)[0])){fail(p,'expected a statement, task, or collection-scoped record subject');return;}
      const kind=Object.keys(value)[0];ref(value[kind],p+'.'+kind,kind);
    };
    for(const [i,a]of list(model.assets,'$.assets').entries()){
      const p='$.assets['+i+']';if(!shape(a,p,['id','subject','label','description','mediaType','uri','source']))continue;
      identify(a,p,'asset');subject(a.subject,p+'.subject');text(a.label,p+'.label');text(a.description,p+'.description');ref(a.source,p+'.source','source');
      if(!['image/png','image/jpeg','image/webp'].includes(a.mediaType))fail(p+'.mediaType','unsupported content format');
      if(typeof a.uri!=='string'||!/^sha256:[a-f0-9]{64}$/.test(a.uri))fail(p+'.uri','content-addressed artifact identity required');
    }
    for(const [i,a]of list(model.actions,'$.actions').entries()){
      const p='$.actions['+i+']';if(!shape(a,p,['id','subject','purpose','target','effect','source']))continue;
      identify(a,p,'action');subject(a.subject,p+'.subject');text(a.purpose,p+'.purpose');ref(a.source,p+'.source','source');
      if(!validHandoffTarget(a.target))fail(p+'.target','expected HTTP resource or supported single-recipient mailto destination');
      if(shape(a.effect,p+'.effect',['kind','description'])){if(a.effect.kind!=='handoff')fail(p+'.effect.kind','only an explicit external handoff is supported');text(a.effect.description,p+'.effect.description');}
    }
  }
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
export const NUMERIC_QUERY_OPERATORS=['eq','lte','gte'];
// #1446: one business quantity, one condition, BOTH ends. A shopper's "between 3000 and 6000" is a
// single condition on a single quantity, but a numeric field only admitted one endpoint per operator,
// and the reader control de-duplicates by field, so the second bound could not even be typed: the
// reader would have had to submit two conditions that can contradict each other. `between` is the
// missing word. It is generic -- no case, field or business term is named here, and the open-ended
// operators keep their exact meaning. Bounds are CLOSED: a price equal to either end is inside.
export const RANGE_QUERY_OPERATOR='between';
export const NUMERIC_FIELD_OPERATORS=[...NUMERIC_QUERY_OPERATORS,RANGE_QUERY_OPERATOR];
// #1428: how a record answers more than one stated condition. `all` is the meaning every existing
// caller already had and stays the default, so no stored query, page byte or reading moves. `any`
// is the missing case a reader hits when the conditions being stated belong to DIFFERENT records --
// "which of these charges apply to my transaction?" -- where an AND over one record can only ever
// be empty. The connector is a property of the query, not of a case: the engine still knows nothing
// about surcharges, cards or currency.
export const QUERY_MATCHES=['all','any'];
// One business quantity, one condition. Without this a reader had to type the same
// weekly figure into two separate bounds and could submit bounds that contradict.
export const SPAN_QUERY_OPERATORS=['contains'];
// #1446: only a plain numeric field gains `between`. A span already IS a band and answers one quantity
// with `contains`; adding a second way to state a band there would be two spellings of one question.
export const queryOperators=field=>field.type==='span'?SPAN_QUERY_OPERATORS:field.type==='number'?NUMERIC_FIELD_OPERATORS:NUMERIC_QUERY_OPERATORS;
// #1319: does a record's text contain the reader's keyword as the word they typed? A Latin term is
// looked for as a WORD: `ACH` must not match the `each` in "for each dispute you appeal", which is
// a different word that happens to contain the same letters. A CJK term keeps substring matching
// (Chinese has no spaces to anchor a boundary to), and a purely numeric term keeps substring
// matching too, because digit prefixes are how people search numbers.
// Measured, not assumed: on the stripe delivery `收费与适用条件 = ACH` returned 6 rows of which 2
// said only `each`; the declared task "every returned row mentions ACH" was false for both, while
// the gate reported it passed because its own check used the same substring test as the matcher.
const LATIN_WORD=/^[A-Za-z][A-Za-z0-9]*$/;
export function containsTerm(text,term){
  const hay=String(text??'').toLocaleLowerCase('en'),needle=String(term).toLocaleLowerCase('en'),glued=c=>c!==undefined&&/[A-Za-z0-9_]/.test(c);
  if(!LATIN_WORD.test(needle))return hay.includes(needle);
  for(let at=hay.indexOf(needle);at>=0;at=hay.indexOf(needle,at+1))if(!glued(hay[at-1])&&!glued(hay[at+needle.length]))return true;
  return false;
}

// #1367: this control is a LOOKUP over the retrieved material, not a filter. On a reference field
// `Payments` legitimately hits `Managed Payments`, because the page promises to find. What a reader
// cannot see is which field and which value made a row come back, so the filter and the stated
// reason are computed by the same function and cannot disagree.
export function matchedText(model,field,stored,term){
  const target=field.type==='reference'?model.collections.find(c=>c.id===field.collection)?.records.find(r=>r.id===stored):null;
  // The label first: it is the only text the reader can see, so a reason that quoted the opaque
  // stored id would name something the page never shows. The stored id is a fallback, not the lead.
  return [target?.label,stored].filter(v=>v!==null&&v!==undefined).find(x=>containsTerm(x,term))??null;
}

function compileFacts(model,task,collection,selected,query={},match='all') {
  if(!QUERY_MATCHES.includes(match))throw Error('Unsupported query connector: '+match);
  const concept=model.concepts.find(c=>c.id===collection.concept);
  const fields=selected.map(id=>concept.properties.find(f=>f.id===id));
  // Validate even when the current collection has no records. A missing value never satisfies a
  // numeric bound, and a bound uses the field's declared unit.
  for(const [key,value]of Object.entries(query)){
    const field=fields.find(f=>f.id===key);
    // #1446: `between` carries BOTH ends of one quantity. A reversed pair is the reader's own mistake
    // and must be refused loudly: answering it with an empty set would read as "no such phone".
    if(plain(value)){
      if(field.type==='span'){if(model.version!==VERSION||Object.keys(value).length!==1||!SPAN_QUERY_OPERATORS.includes(Object.keys(value)[0])||!validScalar('number',Object.values(value)[0]))throw Error('Expected one finite quantity to test against the span');}
      else if(model.version!=='0.5'||field.type!=='number'||Object.keys(value).length!==1)throw Error('Expected one finite numeric query comparison');
      else if(Object.keys(value)[0]===RANGE_QUERY_OPERATOR){
        const ends=Object.values(value)[0];
        if(!Array.isArray(ends)||ends.length!==2||!ends.every(end=>validScalar('number',end)))throw Error('Expected two finite numbers to bound the range');
        if(ends[0]>ends[1])throw Error('The range starts above where it ends');
      }
      else if(!NUMERIC_QUERY_OPERATORS.includes(Object.keys(value)[0])||!validScalar('number',Object.values(value)[0]))throw Error('Expected one finite numeric query comparison');
    }
    // #1450: SEVERAL values of ONE field -- "replacement or inversion". The connector in #1428 composes
    // different FIELDS; it cannot express two values of the same field, and the reader control
    // de-duplicates by field, so this could not even be tried on the page. Each value is answered by
    // the field's EXISTING single-value meaning; no new matching is introduced here.
    else if(Array.isArray(value)){
      // A span already IS a band and a number takes `between` for one, so a list on either would be a
      // second spelling of a question that already has one.
      if(field.type==='span'||field.type==='number'||model.version!=='0.5')throw Error('Several values are not supported for this field');
      if(!value.length)throw Error('A list of values cannot be empty: state at least one');
      for(const item of value){
        const scalar=['text','reference'].includes(field.type)?typeof item==='string':validScalar(field.type,item);
        if(!scalar)throw Error('Every stated value must be a valid '+field.type+' value');
      }
    }
    else if(!['string','number',...(['0.4','0.5'].includes(model.version)?['boolean']:[])].includes(typeof value)||(typeof value==='number'&&!Number.isFinite(value)))throw Error('Query requires finite scalar values or a supported typed comparison');
  }
  // #1467: a quantity the source never states is not a quantity that fails the bound. `false` means
  // "answered no"; `null` means "could not be decided". The answer set does not change (an unknown
  // never matches), but how many rows the page could NOT decide is knowledge the page now owns.
  // Only quantities are three-valued: a keyword or a boolean on a field the source left blank is
  // answerably false -- a record with no stated text does not state that text.
  const missingFigure=(f,value)=>value===null&&['number','span'].includes(f.type);
  const answersPredicate=([k,v])=>r=>{
    const f=fields.find(f=>f.id===k),value=r.values[k];
    if(plain(v)&&f.type==='span'){const bound=Object.values(v)[0];
      // An open band has no upper end, so a figure above it still belongs to it.
      if(missingFigure(f,value))return null;
      // #1773: `above` excludes its own figure, so the reader's figure equal to it is NOT in the band.
      // Both other shapes keep their exact meaning: `from` has always been inclusive.
      return typeof value==='object'&&('above'in value?bound>value.above:'to'in value?value.from<=bound&&bound<=value.to:value.from<=bound);}
    if(plain(v)){const [operator,bound]=Object.entries(v)[0];
      if(missingFigure(f,value))return null;
      // #1446: both ends are CLOSED. A price equal to either stated end belongs to the answer; the
      // reader said "between 3000 and 6000" and a phone at exactly 3000 is one of them.
      if(operator===RANGE_QUERY_OPERATOR)return value>=bound[0]&&value<=bound[1];
      return operator==='eq'?value===bound:operator==='lte'?value<=bound:value>=bound;}
    // #1450: several values of ONE field. Each is answered by the same single-value meaning this field
    // already had, so "replacement or inversion" is not a new kind of question -- it is one question
    // asked of a list. A missing value matches none of them.
    if(Array.isArray(v)){
      if(f.type==='boolean')return v.some(item=>value===item);
      if(['text','reference'].includes(f.type))return v.some(item=>matchedText(model,f,value,item)!==null);
      return value!==null&&v.some(item=>value===item);
    }
    // A stated boolean is a claim about the value, not a keyword: `是` must not be fetched by finding
    // the letters of `true` somewhere in a string (there is no string, and the reason would print a
    // machine word the page never shows the reader).
    if(f.type==='boolean')return value===v;
    return matchedText(model,f,value,v)!==null;
  };
  // `all` is what every stored query already meant. `any` collects the rows that answer at least one
  // stated condition -- the case a reader hits when the conditions belong to different records.
  // With no condition stated nothing was asserted, so every row answers and every row is in.
  const predicates=Object.entries(query).map(answersPredicate);
  // Three-valued combination, so "not decided" survives the connector instead of collapsing into
  // "no". `all` is false as soon as one condition is answered no, and undecided when none is false
  // but one is unknown; `any` is the mirror image.
  const decide=r=>{
    if(!predicates.length)return true;const results=predicates.map(test=>test(r));
    if(match==='any')return results.includes(true)?true:results.includes(null)?null:false;
    return results.includes(false)?false:results.includes(null)?null:true;
  };
  // Which stated conditions this record could not be decided on: quantity fields it was asked about
  // that the source leaves blank. A reader who asks "at most 5000" of a model with no price must be
  // told that model's answer is missing, not that it failed.
  const undecidedFields=r=>Object.keys(query).filter(key=>missingFigure(fields.find(f=>f.id===key),r.values[key])).sort();
  const records=collection.records.filter(r=>decide(r)===true).slice().sort((a,b)=>{
    // Canonical storage order is not a business ranking or a presentation rule.
    if(collection.order.kind==='unordered')return a.id.localeCompare(b.id,'en');
    // A span is ordered by where it starts: that is what the source table does, low band first.
    const field=concept.properties.find(f=>f.id===collection.order.by),normalize=v=>v!==null&&field.type==='instant'?Date.parse(v):v!==null&&field.type==='span'?(v.from??v.above):v;
    const x=normalize(a.values[collection.order.by]),y=normalize(b.values[collection.order.by]);
    const d=x===y?0:x===null?1:y===null?-1:x<y?-1:1;
    return d*(collection.order.direction==='ascending'?1:-1)||a.id.localeCompare(b.id,'en');
  });
  // Stated per returned row: which condition field matched, and the stored text it matched on.
  // Only for the keyword conditions a reader types; a numeric bound is already visible in the row.
  const matchReasons=model.version!==VERSION||!Object.keys(query).length?undefined:records.flatMap(r=>fields.filter(f=>f.id in query&&!plain(query[f.id])).map(f=>{
    // #1450: when several values were stated, the reason names the ONE that actually brought this row
    // in -- not the whole list, and never a value the row does not have. A row that satisfies more
    // than one stated value gets one reason per satisfied value, so nothing is hidden from the reader.
    if(Array.isArray(query[f.id])){
      const hits=[];
      for(const item of query[f.id]){
        if(f.type==='boolean'){if(r.values[f.id]===item)hits.push(String(item));continue;}
        const hit=['text','reference'].includes(f.type)?matchedText(model,f,r.values[f.id],item):(r.values[f.id]===item?item:null);
        if(hit!==null&&hit!==undefined)hits.push(String(hit));
      }
      return hits.length?hits.map(value=>({record:r.id,property:f.id,value})):null;
    }
    // A boolean is answered by value, so the stated reason is the reader's own word for that value.
    if(f.type==='boolean')return r.values[f.id]===query[f.id]?{record:r.id,property:f.id,value:String(query[f.id])}:null;
    const hit=matchedText(model,f,r.values[f.id],query[f.id]);
    return hit===null?null:{record:r.id,property:f.id,value:String(hit)};
  }).filter(Boolean).flat());
  const targets=model.collections.filter(c=>fields.some(f=>f.type==='reference'&&f.collection===c.id));
  const references=targets.flatMap(c=>c.records.filter(r=>records.some(record=>fields.some(f=>f.collection===c.id&&record.values[f.id]===r.id))).map(r=>({collection:c.id,record:r.id,label:r.label})));
  // #1489: a `qualifies` relation whose BOTH ends are collections says the reader cannot use one
  // without the other -- the 1.5%/1% surcharges on a card transaction are only meaningful on top of
  // the 2.9% + US$0.30 base rate they are added to. Measured before this was written: on the stripe
  // delivery page the answer printed "2 / 3" with the two surcharges and not one word of the rate
  // they sit on, because contentScope only walks to -> from and compile only ever returned
  // `statements`. That is the "machine passed it, the reader cannot get their answer" shape.
  //
  // Only collection <-> collection qualifies compose. A statement endpoint is prose and already
  // travels in `statements` (huawei `reference-price`, sspai `tool-scope`, gov-uk `tax-year`), so
  // those models compile byte-for-byte as before.
  //
  // Only the `from -> to` direction composes, and that is the engine's existing contract rather than
  // a choice made here: validate() refuses a model in which a fact-query task's subject brings a
  // second collection into scope ('a fact query has one collection subject'). The reverse direction
  // is therefore unreachable -- a model that tried it does not compile at all -- and relaxing that
  // rule to make the arrow symmetric would be a different change with its own evidence. So a task
  // about `surcharges` gets the `base-rates` they qualify; a task about `base-rates` still stands on
  // its own records.
  //
  // The composed collection keeps its OWN label, fields, coverage and reference labels, and is never
  // merged into the answer set: `records` above stays exactly the subject collection's rows, so every
  // existing "N / M" count on the page means what it meant before.
  const composition=model.relations.filter(r=>r.type==='qualifies'&&r.from===collection.id).map(r=>{
    const other=model.collections.find(c=>c.id===r.to);
    // Only a COLLECTION endpoint composes. A statement endpoint already travels in `statements`.
    if(!other)return null;
    const otherConcept=model.concepts.find(c=>c.id===other.concept),otherFields=(otherConcept?.properties??[]).slice();
    // A composed collection may itself carry reference fields. Those labels come from the composed
    // collection's own records, not from the answer's, so a page can print a readable name without
    // borrowing an identity it does not own.
    const referenceFields=otherFields.filter(f=>f.type==='reference');
    const composedReferences=referenceFields.flatMap(f=>{const target=model.collections.find(c=>c.id===f.collection);
      return (target?.records??[]).filter(t=>other.records.some(r=>r.values[f.id]===t.id)).map(t=>({collection:target.id,record:t.id,label:t.label}));});
    return {relation:{id:r.id,type:r.type,from:r.from,to:r.to},collection:{id:other.id,label:other.label,total:other.records.length,coverage:other.coverage},
      fields:otherFields,...(composedReferences.length?{references:composedReferences}:{}),
      records:other.records.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id),'en')).map(r=>({id:r.id,...(r.label?{label:r.label}:{}),values:Object.fromEntries(otherFields.map(f=>[f.id,r.values[f.id]]))}))};
  }).filter(Boolean).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'));
  const sourceIds=new Set([collection.source,...targets.map(c=>c.source),...composition.map(c=>model.collections.find(x=>x.id===c.collection.id).source)]);
  // #1467: the rows the page could not decide, and on which stated quantity. Without this the answer
  // set silently reads as "these are all the records that satisfy you", when 11 of them were never
  // checked. Kept separate from `records` so no existing reader of the answer set changes meaning.
  const undecidedRecords=Object.keys(query).length?collection.records.filter(r=>decide(r)===null):[],
    undecidedFieldsUsed=[...new Set(undecidedRecords.flatMap(undecidedFields))].sort(),
    // Each entry carries the record's own label, because the reader must be able to recognise the row
    // that was not compared -- printing an opaque id would name something the page never shows.
    undecided=undecidedRecords.length?{total:undecidedRecords.length,fields:undecidedFieldsUsed.map(id=>({id,count:undecidedRecords.filter(r=>undecidedFields(r).includes(id)).length,records:undecidedRecords.filter(r=>undecidedFields(r).includes(id)).map(r=>({record:r.id,label:r.label??r.id})).sort((a,b)=>a.record.localeCompare(b.record,'en'))}))}:undefined;
  return {model:model.id,task,collection:{id:collection.id,label:collection.label,order:collection.order,coverage:collection.coverage,total:collection.records.length},fields,...(match==='any'?{match}:{}),...(undecided?{undecided}:{}),...(composition.length?{composition}:{}),...(matchReasons?.length?{matchReasons}:{}),records:records.map(r=>({id:r.id,...(model.version==='0.5'&&r.label?{label:r.label}:{}),values:Object.fromEntries(fields.map(f=>[f.id,r.values[f.id]]))})),...(fields.some(f=>f.type==='reference')?{references}:{}),statements:[],relations:[],sources:model.sources.filter(s=>sourceIds.has(s.id)),query:{...query}};
}
export function compile(model, taskId, query={}, options={}) {
  // Absent means the historical meaning. An explicitly passed null/'' is a caller error, not "unspecified".
  const match=options.match===undefined?'all':options.match;
  if(!QUERY_MATCHES.includes(match))throw Error('Unsupported query connector: '+match);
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
  const withResources=(plan,nested=false)=>{
    if(model.version!=='0.5')return plan;
    const evidence=plan.evidence?.map(p=>withResources(p,true));
    const applies=a=>a.subject.collection?a.subject.collection===plan.collection?.id&&plan.records.some(r=>r.id===a.subject.record):!nested&&(a.subject.statement?statements.some(s=>s.id===a.subject.statement):a.subject.task===task.id);
    const assets=model.assets.filter(applies),actions=model.actions.filter(applies),sourceIds=new Set([...plan.sources.map(s=>s.id),...(evidence??[]).flatMap(p=>p.sources.map(s=>s.id)),...assets.map(a=>a.source),...actions.map(a=>a.source)]);
    return {...plan,syntaxVersion:'0.5',...(evidence?{evidence}:{}),...(assets.length?{assets}:{}),...(actions.length?{actions}:{}),sources:model.sources.filter(s=>sourceIds.has(s.id))};
  };
  if(discourse){
    if(Object.keys(query).length)throw Error('Statement understanding has no record query');
    // #1489: a composed qualification belongs to the ANSWER the reader asked for, not to every
    // collection that happens to be listed as evidence. This screen already shows the qualified
    // collection as a sibling evidence entry, so composing it inside another evidence entry would
    // print the same figures twice under two headings. Stripped here and not suppressed inside
    // compileFacts, so the direct fact-query answer keeps its composition.
    const evidence=model.collections.filter(c=>relevant.has(c.id)).map(c=>{const p=compileFacts(model,task,c,model.concepts.find(x=>x.id===c.concept).properties.map(f=>f.id));delete p.composition;return p;});
    const sourceIds=new Set([...statements.map(s=>s.source),...evidence.flatMap(p=>p.sources.map(s=>s.id))]);
    return withResources({kind:'discourse',model:model.id,task,focus:task.subject,statements,relations,...(evidence.length?{evidence}:{}),sources:model.sources.filter(s=>sourceIds.has(s.id)),query:{}});
  }
  const collection=model.collections.find(c=>c.id===task.subject),plan=compileFacts(model,task,collection,task.fields,query,match);
  const sourceIds=new Set([...plan.sources.map(s=>s.id),...statements.map(s=>s.source)]);
  return withResources({...plan,statements,relations,sources:model.sources.filter(s=>sourceIds.has(s.id))});
}

export function referenceLabel(plan,field,value){return plan.references?.find(r=>r.collection===field.collection&&r.record===value)?.label;}
export function knowledgeReferences(knowledge){return {references:knowledge.collections.flatMap(c=>c.records.map(r=>({collection:c.id,record:r.id,label:r.label}))) };}

// Obligations carry ownership, types, order, qualification and provenance, not component names.
export function obligations(plan) {
  const flexible=plan.syntaxVersion==='0.5',byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const task=flexible?{...plan.task,...Object.fromEntries(['fields','context','requires'].filter(k=>Array.isArray(plan.task[k])).map(k=>[k,plan.task[k].slice().sort()]))}:plan.task;
  const version=flexible?{syntaxVersion:plan.syntaxVersion}:{};
  const resources={...(plan.assets?.length?{assets:plan.assets.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'))}:{}),...(plan.actions?.length?{actions:plan.actions.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'))}:{})};
  if(plan.kind==='discourse'){
    const byId=xs=>xs.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'));
    return {...version,model:plan.model,task,focus:plan.focus,...resources,...(plan.evidence?.length?{evidence:plan.evidence.map(obligations).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'))}:{}),statements:byId(plan.statements),relations:byId(plan.relations),sources:byId(plan.sources),query:plan.query};
  }
  return {
    ...version,model:plan.model,task,collection:plan.collection,fields:flexible?byId(plan.fields):plan.fields,...(flexible&&plan.match?{match:plan.match}:{}),...(flexible&&plan.undecided?{undecided:{total:plan.undecided.total,fields:plan.undecided.fields.map(f=>({id:f.id,count:f.count,records:f.records.slice().sort((a,b)=>a.record.localeCompare(b.record,'en'))})).sort((a,b)=>a.id.localeCompare(b.id,'en'))}}:{}),
    // #1489: the composed qualification travels with the answer as an obligation, in the same shape
    // the answer set uses: fields in id order, records in id order. A page that drops the composed
    // rows, renames the collection or prints a different record set fails verification -- that is
    // what makes "the base rate reached the reader" a checkable claim instead of a screenshot.
    ...(flexible&&plan.composition?{composition:plan.composition.map(c=>({relation:c.relation,collection:{id:c.collection.id,label:c.collection.label},fields:c.fields.slice().sort((a,b)=>a.id.localeCompare(b.id,'en')),records:c.records.slice().sort((a,b)=>a.id.localeCompare(b.id,'en'))})).sort((a,b)=>a.collection.id.localeCompare(b.collection.id,'en'))}:{}),...(flexible&&plan.matchReasons?{matchReasons:plan.matchReasons.slice().sort((a,b)=>a.record.localeCompare(b.record,'en')||a.property.localeCompare(b.property,'en'))}:{}),...(flexible&&plan.references?{references:plan.references.slice().sort((a,b)=>a.collection.localeCompare(b.collection,'en')||a.record.localeCompare(b.record,'en'))}:{}),...resources,
    facts:(flexible?byId(plan.records):plan.records).flatMap(r=>(flexible?byId(plan.fields):plan.fields).map(f=>({record:r.id,property:f.id,type:f.type,value:r.values[f.id],...(f.type==='reference'&&r.values[f.id]!==null?{label:referenceLabel(plan,f,r.values[f.id])}:{})}))),
    [plan.collection.order.kind==='unordered'?'recordSet':'recordOrder']:plan.records.map(r=>r.id).sort(plan.collection.order.kind==='unordered'?(a,b)=>a.localeCompare(b,'en'):()=>0),...(plan.records.some(r=>r.label)?{recordLabels:(flexible?byId(plan.records):plan.records).map(r=>({record:r.id,label:r.label??null}))}:{}),statements:flexible?byId(plan.statements):plan.statements,relations:flexible?byId(plan.relations):plan.relations,sources:flexible?byId(plan.sources):plan.sources,query:plan.query,
  };
}

export function verify(expected, observed) {
  const errors=[];
  const check=(name,a,b)=>{try{if(canonical(a)!==canonical(b))errors.push({path:name,message:'semantic obligation mismatch'});}catch(error){errors.push({path:name,message:error.message});}};
  for(const key of Object.keys(expected)) check(key,expected[key],observed?.[key]);
  if (plain(observed)) for(const k of Object.keys(observed)) if(!(k in expected)) errors.push({path:k,message:'unexpected obligation'});
  return {ok:errors.length===0,errors};
}
