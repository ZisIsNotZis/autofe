import {renderResources,observeResources,assertContentReachable} from './resources.mjs';
import {obligations, verify,referenceLabel,canonical} from './core.mjs';
import {formatInstant,validInstant} from './temporal.mjs';
import {uiText,relationLabels} from './ui-text.mjs';
import {renderDiscourse,observeDiscourse} from './discourse-projection.mjs';
export const POLICIES=['analytical','reading'];
export const escape = x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=x=>escape(x);
export const display=(v,language)=>v===null?uiText(language).unknown:v===true?uiText(language).yes:v===false?uiText(language).no:String(v);
const coverageText=language=>{const t=uiText(language);return {complete:t.coverageComplete,partial:t.coveragePartial,snapshot:t.coverageSnapshot};};
export function renderValue(plan,f,value,language){
  if(f.type==='reference'&&value!==null){const label=referenceLabel(plan,f,value),unique=plan.syntaxVersion==='0.5'&&plan.references.filter(r=>r.collection===f.collection&&r.label===label).length===1;return `<span data-reference-label>${escape(label)}</span>${unique?'':` <small data-reference-id>${escape(value)}</small>`}`;}
  if(f.type==='span'&&value!==null){const t=uiText(language);
    // #1773: `above` prints its own wording, so "over 967" never reads as "from 967".
    if('above'in value)return `<span data-span-above>${escape(t.spanAbove)}</span><span data-span-from>${escape(String(value.above))}</span>`;
    // A band is read as one sentence, so its two ends need a word between them: without one the page
    // printed "96481" for the band 96 to 481. No case on disk displayed a span until #1773, which is
    // why nothing caught it; the separator is read back by observeValue from the same markup.
    return `<span data-span-from>${escape(String(value.from))}</span> <span data-span-between>${escape(t.spanBetween)}</span> <span data-span-to>${'to'in value?escape(String(value.to)):`<span data-span-open>${escape(t.spanOpen)}</span>`}</span>`;}
  return f.type==='instant'&&validInstant(value)?`<time datetime="${escape(value)}">${escape(formatInstant(value))}</time>`:escape(display(value,language));
}
export function observeValue(el,context={}){
  const t=uiText(context.language);
  if(el.dataset.null==='true'){if(el.textContent!==t.unknown)throw Error('Visible unknown value changed');return null;}
  if(el.dataset.type==='boolean'){if(![t.yes,t.no].includes(el.textContent))throw Error('Invalid visible boolean');return el.textContent===t.yes;}
  if(el.dataset.type==='instant'){
    const time=el.querySelector('time');if(!time)return el.textContent;
    const raw=time.getAttribute('datetime');if(time.textContent!==formatInstant(raw))throw Error('Visible instant does not match its value');return raw;
  }
  if(el.dataset.type==='reference'){
    const explicit=el.querySelector('[data-reference-id]');if(explicit)return explicit.textContent;
    const label=el.querySelector('[data-reference-label]')?.textContent,matches=context.references?.filter(r=>r.collection===context.field?.collection&&r.label===label)??[];
    if(matches.length!==1)throw Error('Visible reference label does not identify one object');return matches[0].record;
  }
  if(el.dataset.type==='number'){const value=Number(el.textContent);if(!el.textContent.trim()||!Number.isFinite(value))throw Error('Invalid visible number');return value;}
  if(el.dataset.type==='span'){
    // Read the two ends back from the page, never from the plan, so a swapped bound is visible.
    const above=el.querySelector('[data-span-above]'),from=Number(el.querySelector('[data-span-from]')?.textContent),to=el.querySelector('[data-span-to]'),open=to?.querySelector('[data-span-open]');
    if(!Number.isFinite(from))throw Error('Invalid visible span start');
    if(above){if(above.textContent!==uiText(context.language).spanAbove)throw Error('Visible lower-exclusive span changed');return {above:from};}
    if(open){if(open.textContent!==uiText(context.language).spanOpen)throw Error('Visible open span changed');return {from,open:true};}
    // The two ends are one statement, so the word between them is part of what is verified.
    const between=el.querySelector('[data-span-between]');if(!between||between.textContent!==uiText(context.language).spanBetween)throw Error('Visible span separator changed');
    const end=Number(to?.textContent);if(!Number.isFinite(end))throw Error('Invalid visible span end');if(end<from)throw Error('Visible span ends before it starts');return {from,to:end};
  }
  return el.textContent;
}
// #1489: reading a composed record's value back off the page. Deliberately a separate reader from
// `observeValue`: the composed section is not a row of the answer, so borrowing the answer's reader
// would compare it against the answer's fields and references. A value that cannot be read back is
// an error, never a silent `null` that would agree with a missing figure.
export function observeComposedValue(el,field,composed,context={}){
  if(field.type==='number'){const value=Number(el.textContent);if(!el.textContent.trim()||!Number.isFinite(value))throw Error('Invalid visible composed number: '+field.id);return value;}
  if(field.type==='boolean'){const t=uiText(context.language);if(![t.yes,t.no].includes(el.textContent))throw Error('Invalid visible composed boolean: '+field.id);return el.textContent===t.yes;}
  if(field.type==='reference'){const label=el.querySelector('[data-composition-reference-label]')?.textContent;
    const matches=(composed.references??[]).filter(r=>r.collection===field.collection&&r.label===label);
    if(matches.length!==1)throw Error('Visible composed reference does not identify one object: '+field.id);return matches[0].record;}
  if(field.type==='span'){const above=el.querySelector('[data-composition-span-above]'),from=Number(el.querySelector('[data-composition-span-from]')?.textContent),to=el.querySelector('[data-composition-span-to]'),open=to?.querySelector('[data-composition-span-open]');
    if(!Number.isFinite(from))throw Error('Invalid visible composed span start: '+field.id);
    if(above)return {above:from};
    if(open)return {from,open:true};
    const between=el.querySelector('[data-composition-span-between]');if(!between||between.textContent!==uiText(context.language).spanBetween)throw Error('Visible composed span separator changed');
    const end=Number(to?.textContent);if(!Number.isFinite(end))throw Error('Invalid visible composed span end: '+field.id);return {from,to:end};}
  return el.textContent;
}
const jsonEvidence=(kind,value)=>`<li data-evidence="${kind}"><code>${escape(JSON.stringify(value))}</code></li>`;
export function render(plan,policy='analytical',embedded=false,context={}) {
  if(!POLICIES.includes(policy))throw Error('Unknown presentation policy');
  if(plan.kind==='discourse')return renderDiscourse(plan,policy,context);
  if(plan.syntaxVersion==='0.5'&&plan.collection.order.kind==='unordered'&&plan.records.every(r=>r.label)){
    const names=new Intl.Collator(context.locale??'zh-CN',{numeric:true});
    plan={...plan,records:plan.records.slice().sort((a,b)=>names.compare(a.label,b.label)||a.id.localeCompare(b.id,'en'))};
  }
  const fact=(r,f,tag,extra='')=>`<${tag} ${extra} data-property="${attr(f.id)}" data-type="${f.type}" data-null="${r.values[f.id]===null}">${renderValue(plan,f,r.values[f.id],context.language)}</${tag}>`;
  const label=f=>`<span data-label>${escape(f.label)}</span>${f.unit?` <small data-unit>${escape(f.unit)}</small>`:''}`;
  // Why this row came back: the field and the stored text that matched, from the plan's own match
  // reason rather than re-derived from the query, so a lookup that finds a nested name says so.
  const matchReasonSentence=(field,value)=>field?.type==='boolean'?uiText(context.language).matchReasonBoolean(field.label,value):uiText(context.language).matchReason(field?.label??'?',value);
  const matchReasonHTML=r=>(plan.matchReasons??[]).filter(reason=>reason.record===r.id).map(reason=>{const field=plan.fields.find(f=>f.id===reason.property);return `<p class="match-reason" data-match-reason data-match-property="${attr(reason.property)}" data-match-value="${attr(reason.value)}">${escape(matchReasonSentence(field,reason.value))}</p>`;}).join('');
  const recordResources=[...(plan.assets??[]),...(plan.actions??[])].some(a=>a.subject.collection===plan.collection.id);
  const ownership=r=>`data-semantic-owner="record" data-semantic-owner-id="${escape(r.id)}" data-semantic-owner-collection="${escape(plan.collection.id)}"`;
  const nameIsFirst=r=>r.label&&plan.fields[0]?.type==='text'&&r.values[plan.fields[0].id]===r.label;
  const separateNames=plan.records.some(r=>r.label&&!nameIsFirst(r));
  const recordHeading=(r,i)=>r.label?`<h3 ${nameIsFirst(r)?`data-field="${attr(plan.fields[0].id)}"`:''}>${nameIsFirst(r)?`<span class="record-name-definition">${label(plan.fields[0])}</span>${fact(r,plan.fields[0],'span','data-record-label')}`:`<span data-record-label>${escape(r.label)}</span>`}</h3>`:`<span class="ordinal">${String(i+1).padStart(2,'0')}</span>`;
  const reasonOf=id=>(plan.matchReasons??[]).filter(reason=>reason.record===id);
  const t=uiText(context.language),records=policy==='analytical'
    ? `<p class="table-hint">${t.tableHint}</p><div class="table-wrap" tabindex="0" aria-label="${attr(t.scrollableAria(plan.collection.label))}"><table><thead><tr>${separateNames?`<th scope="col">${t.objectHeader}</th>`:''}${plan.fields.map(f=>`<th scope="col" data-field="${attr(f.id)}">${label(f)}</th>`).join('')}${recordResources?`<th scope="col">${t.resourcesHeader}</th>`:''}</tr></thead><tbody>${plan.records.map(r=>`<tr data-record="${attr(r.id)}" ${ownership(r)}>${separateNames?`<th scope="row" ${r.label?'data-record-label':''}>${escape(r.label??r.id)}</th>`:''}${plan.fields.map((f,i)=>fact(r,f,!separateNames&&nameIsFirst(r)&&i===0?'th':'td',!separateNames&&nameIsFirst(r)&&i===0?'scope="row" data-record-label':'')).join('')}${reasonOf(r.id).length?`<td class="record-resources" data-match-reason-cell>${matchReasonHTML(r)}</td>`:''}${recordResources?`<td class="record-resources">${renderResources(plan,'record',r.id,context)}</td>`:''}</tr>`).join('')}</tbody></table></div>`
    : `<div class="dossiers">${plan.records.map((r,i)=>`<article data-record="${attr(r.id)}" ${ownership(r)} class="dossier${r.label?' named-record':''}">${recordHeading(r,i)}${matchReasonHTML(r)}${renderResources(plan,'record',r.id,context,['assets'])}<dl>${plan.fields.slice(nameIsFirst(r)?1:0).map(f=>`<div><dt data-field="${attr(f.id)}">${label(f)}</dt>${fact(r,f,'dd')}</div>`).join('')}</dl>${renderResources(plan,'record',r.id,context,['actions'])}</article>`).join('')}</div>`;
  const o=obligations(plan),headingTag=context.experience==='publication'&&!embedded?'h1':'h2';
  const primary=new Set([...plan.task.context,...plan.relations.filter(r=>[plan.task.id,plan.task.subject].includes(r.to)).map(r=>r.from)]);
  for(let size=-1;size!==primary.size;){size=primary.size;for(const relation of plan.relations)if(relation.type==='qualifies'&&primary.has(relation.to))primary.add(relation.from);}
  const statementHTML=s=>`<section data-semantic-owner="statement" data-semantic-owner-id="${escape(s.id)}">${s.label?`<h3 data-statement-label>${escape(s.label)}</h3>`:''}<p data-statement="${attr(s.id)}" data-source="${attr(s.source)}">${escape(s.text)}</p>${renderResources(plan,'statement',s.id,context)}</section>`;
  const secondary=context.experience==='publication'?plan.statements.filter(s=>!primary.has(s.id)):[];
  const contextHTML=plan.statements.filter(s=>!secondary.includes(s)).map(statementHTML).join('')+(secondary.length?`<details class="supporting-context"><summary>${t.supportingContext(secondary.length)}</summary>${secondary.map(statementHTML).join('')}</details>`:'');
  const relationLabelsHere=relationLabels(context.language);
  // #1489: a `qualifies` relation between two collections means the reader needs both to answer the
  // question they asked. Rendered as its own section, labelled by the composed collection's own
  // label, with the record identity readable -- so "the base rate reached the reader" is checkable by
  // reading the page, not by trusting that some other task on the same page prints it.
  const composedValue=(c,f,value)=>{
    if(value===null)return escape(uiText(context.language).unknown);
    if(f.type==='reference'){const label=(c.references??[]).find(r=>r.collection===f.collection&&r.record===value)?.label??null;return label===null?escape(String(value)):`<span data-composition-reference-label>${escape(label)}</span>`;}
    if(f.type==='span'&&value&&typeof value==='object'&&'above'in value){const t2=uiText(context.language);return `<span data-composition-span-above>${escape(t2.spanAbove)}</span><span data-composition-span-from>${escape(String(value.above))}</span>`;}
    if(f.type==='span'&&value&&typeof value==='object'){const t2=uiText(context.language);return `<span data-composition-span-from>${escape(String(value.from))}</span> <span data-composition-span-between>${escape(t2.spanBetween)}</span> <span data-composition-span-to>${'to'in value?escape(String(value.to)):`<span data-composition-span-open>${escape(t2.spanOpen)}</span>`}</span>`;}
    return escape(display(value,context.language));
  };
  const compositionHTML=!(plan.composition??[]).length?'':plan.composition.map(c=>`<section class="composition" data-composition="${attr(c.collection.id)}" data-composition-relation="${attr(c.relation.id)}" data-composition-answered="${plan.records.length}"><h3 data-composition-title>${escape(t.compositionTitle(c.collection.label,plan.records.length))}</h3><p class="composition-note" data-composition-note>${escape(t.compositionNote(plan.collection.label,c.collection.label,plan.records.length))}</p>${c.records.map(r=>`<article class="composition-record" data-composition-record="${attr(r.id)}" data-composition-collection="${attr(c.collection.id)}">${r.label?`<h4 data-composition-record-label>${escape(r.label)}</h4>`:''}<dl>${c.fields.map(f=>`<div><dt data-composition-field="${attr(f.id)}">${escape(f.label)}${f.unit?` <small data-composition-unit>${escape(f.unit)}</small>`:''}</dt><dd data-composition-property="${attr(f.id)}" data-composition-type="${f.type}" data-composition-null="${r.values[f.id]===null}">${composedValue(c,f,r.values[f.id])}</dd></div>`).join('')}</dl></article>`).join('')}</section>`).join('');
  // #1467: an answer about a quantity is only complete for records that STATE that quantity. The
  // count alone ('18 / 54') reads as 'these are the 18 that qualify', so the rows that were never
  // checked are named here, with the field that made them undecidable. Rendered only when the
  // engine reports such rows, so a page with no undecidable rows is byte-identical to before.
  const undecidedHTML=!plan.undecided?'':`<section class="undecided" data-undecided data-undecided-total="${plan.undecided.total}"><h3>${escape(t.undecidedTitle(plan.undecided.total))}</h3><p>${escape(t.undecidedBody(plan.undecided.fields.map(f=>plan.fields.find(x=>x.id===f.id)?.label??f.id).join(t.undecidedJoin??'、'),plan.undecided.total))}</p>${plan.undecided.fields.map(f=>`<p data-undecided-field="${attr(f.id)}" data-undecided-count="${f.count}">${escape(t.undecidedList(f.records.map(r=>r.label)))}${f.records.map(r=>`<span data-undecided-record="${attr(r.record)}" hidden></span>`).join('')}</p>`).join('')}</section>`;
  return `<section class="projection" data-task-verb="${escape(plan.task.verb)}" data-collection-id="${escape(plan.collection.id)}" data-policy="${policy}" data-embedded="${embedded}"><header class="result-heading" data-semantic-owner="task" data-semantic-owner-id="${escape(plan.task.id)}"><div><p class="eyebrow">${context.experience==='publication'?'':escape(plan.task.verb.toUpperCase())+' / '}<span data-collection-label>${escape(plan.collection.label)}</span></p><${headingTag} ${embedded?'':'data-task-purpose'}>${escape(embedded?plan.collection.label:plan.task.purpose)}</${headingTag}>${renderResources(plan,'task',plan.task.id,context)}</div><span class="count" data-record-count>${plan.records.length} / ${plan.collection.total}</span></header>
  <p class="coverage"><span data-coverage-kind data-kind="${escape(plan.collection.coverage.kind)}">${coverageText(context.language)[plan.collection.coverage.kind]}</span> <span class="scope-text" data-coverage-description>${escape(plan.collection.coverage.description)}</span> <time data-coverage-at>${escape(plan.collection.coverage.asOf)}</time></p>
  ${undecidedHTML}
  ${plan.records.length?records:`<div class="empty"><h3>${t.emptyTitle}</h3><p>${t.emptyBody}</p></div>`}
  <div class="context">${contextHTML}</div>
  ${compositionHTML}
  <details class="evidence"><summary>${t.checkViewClaims}</summary><p>${plan.collection.order.kind==='unordered'?t.noOrder:t.orderBasis+escape(plan.collection.order.meaning)}</p>
  <ul>${plan.relations.map(r=>`<li class="relation">${escape(r.from)} <strong>${relationLabelsHere[r.type]}</strong> ${escape(r.to)}</li>`).join('')}</ul>
  <ul class="source-list">${plan.sources.map(s=>`<li data-source-evidence="${attr(s.id)}"><a href="${attr(s.url)}" target="_blank" rel="noreferrer">${escape(new URL(s.url).hostname)}</a><p>${escape(s.scope)}</p><code>${escape(s.sha256)}</code></li>`).join('')}</ul>
   <ul class="machine-evidence">${[...(o.syntaxVersion?['syntaxVersion']:[]),'model','task','collection','fields',...(o.references?['references']:[]),...(o.match?['match']:[]),...(o.undecided?['undecided']:[]),...(o.composition?['composition']:[]),'relations','sources','query'].map(k=>jsonEvidence(k,o[k])).join('')}</ul></details></section>`;
}

// Facts and statements come from actual rendered ownership and text, not the plan.
// Remaining metadata is inspected verbatim in a visible, expandable evidence block.
export function observe(root,context={}) {
  if(root.querySelector('[data-story-contract]'))return observeDiscourse(root,context);
  const result={};
  for(const el of root.querySelectorAll('[data-evidence]')) {
    const key=el.dataset.evidence;
    if(key in result) throw Error('Duplicate evidence key: '+key);
    result[key]=JSON.parse(el.textContent);
  }
  const rows=[...root.querySelectorAll('[data-record]')];
  const flexible=result.syntaxVersion==='0.5',same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),fieldIds=result.fields.map(f=>f.id);
  const headers=[...root.querySelectorAll('thead th[data-field]')].map(el=>el.dataset.field);
  if(headers.length&&!same(flexible?headers.slice().sort():headers,flexible?fieldIds.slice().sort():fieldIds))throw Error('Rendered column order mismatch');
  for(const row of rows){
    assertContentReachable(row);
    const properties=[...row.querySelectorAll('[data-property]')].map(el=>el.dataset.property);
    if(!same(flexible?properties.slice().sort():properties,flexible?fieldIds.slice().sort():fieldIds))throw Error('Rendered property order mismatch');
    if(headers.length&&!same(headers,properties))throw Error('Rendered column/value association mismatch');
    for(const dt of row.querySelectorAll('dt[data-field]'))if(dt.nextElementSibling?.dataset.property!==dt.dataset.field)throw Error('Rendered label/value association mismatch');
    for(const heading of row.querySelectorAll('h3[data-field]'))if(heading.querySelector('[data-property]')?.dataset.property!==heading.dataset.field)throw Error('Rendered record name association mismatch');
  }
  result[result.collection.order.kind==='unordered'?'recordSet':'recordOrder']=rows.map(el=>el.dataset.record).sort(result.collection.order.kind==='unordered'?(a,b)=>a.localeCompare(b,'en'):()=>0);
  if(rows.some(row=>row.querySelector('[data-record-label]')))result.recordLabels=(flexible?rows.slice().sort((a,b)=>a.dataset.record.localeCompare(b.dataset.record,'en')):rows).map(row=>({record:row.dataset.record,label:row.querySelector('[data-record-label]')?.textContent??null}));
  result.facts=rows.flatMap(row=>[...row.querySelectorAll('[data-property]')].map(el=>{
    assertContentReachable(el);for(const part of el.querySelectorAll('[data-reference-label],[data-reference-id],[data-span-from],[data-span-between],[data-span-to],[data-span-open],[data-span-above],time'))assertContentReachable(part);const field=result.fields.find(f=>f.id===el.dataset.property),value=observeValue(el,{field,references:result.references,language:context.language});
    return {record:row.dataset.record,property:el.dataset.property,type:el.dataset.type,value,...(el.dataset.type==='reference'&&value!==null?{label:el.querySelector('[data-reference-label]')?.textContent}:{})};
  }));
  if(flexible)result.facts.sort((a,b)=>a.record.localeCompare(b.record,'en')||a.property.localeCompare(b.property,'en'));
  // The stated reason is read back from the page. A row that came back for a reason the page does
  // not say, or says a reason the answer does not support, is a mismatch, not a cosmetic detail.
  const reasons=rows.flatMap(row=>[...row.querySelectorAll('[data-match-reason]')].map(el=>{
    assertContentReachable(el);const field=result.fields.find(f=>f.id===el.dataset.matchProperty);
    // The visible sentence is checked against the reader's own wording, so a row cannot state a
    // reason it does not render (or render one the data attribute does not carry).
    const t=uiText(context.language),stated=el.dataset.matchValue??'',
      expected=field?.type==='boolean'?t.matchReasonBoolean(field.label,stated):t.matchReason(field?.label??'?',stated);
    if(!field||el.textContent!==expected)throw Error('Visible match reason mismatch');
    return {record:row.dataset.record,property:el.dataset.matchProperty,value:el.dataset.matchValue};
  }));
  if(reasons.length)result.matchReasons=reasons.sort((a,b)=>a.record.localeCompare(b.record,'en')||a.property.localeCompare(b.property,'en'));
  for(const el of root.querySelectorAll('[data-field]')) {
    assertContentReachable(el);
    const f=result.fields.find(f=>f.id===el.dataset.field);
    if(!f||el.querySelector('[data-label]')?.textContent!==f.label||(el.querySelector('[data-unit]')?.textContent??'')!==(f.unit??''))throw Error('Rendered field definition mismatch');
  }
  if(root.querySelectorAll('[data-source-evidence]').length!==result.sources.length)throw Error('Rendered source count mismatch');
  for(const s of result.sources){
    const el=[...root.querySelectorAll('[data-source-evidence]')].find(el=>el.dataset.sourceEvidence===s.id);
    if(!el||el.querySelector('a')?.getAttribute('href')!==s.url||el.querySelector('p')?.textContent!==s.scope||el.querySelector('code')?.textContent!==s.sha256)throw Error('Rendered source mismatch');
  }
  result.statements=[...root.querySelectorAll('[data-statement]')].map(el=>({id:el.dataset.statement,text:el.textContent,source:el.dataset.source,...(el.parentElement.querySelector('[data-statement-label]')?{label:el.parentElement.querySelector('[data-statement-label]').textContent}:{})}));
  for(const el of root.querySelectorAll('[data-statement],[data-statement-label],[data-record-label]'))assertContentReachable(el);
  if(flexible)result.statements.sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const projection=root.matches('.projection')?root:root.querySelector('.projection');
  if(projection.dataset.embedded!=='true'&&root.querySelector('[data-task-purpose]')?.textContent!==result.task.purpose)throw Error('Visible task purpose mismatch');
  if(root.querySelector('[data-collection-label]')?.textContent!==result.collection.label||root.querySelector('[data-record-count]')?.textContent!==rows.length+' / '+result.collection.total)throw Error('Visible collection identity or count mismatch');
  if(root.querySelector('[data-coverage-kind]')?.dataset.kind!==result.collection.coverage.kind||root.querySelector('[data-coverage-kind]')?.textContent!==coverageText(context.language)[result.collection.coverage.kind]||root.querySelector('[data-coverage-description]')?.textContent!==result.collection.coverage.description||root.querySelector('[data-coverage-at]')?.textContent!==result.collection.coverage.asOf)throw Error('Visible coverage mismatch');
  // #1467: the rows that were never compared are an obligation, not decoration. A page that prints
  // them, prints a different set, or drops the sentence fails verification -- otherwise the sentence
  // could be deleted and every check would still pass, which is the worst kind of green.
  const undecidedSection=root.querySelector('[data-undecided]'),ut=uiText(context.language);
  if(result.undecided){
    if(!undecidedSection||Number(undecidedSection.dataset.undecidedTotal)!==result.undecided.total)throw Error('Visible undecided-rows count changed or is missing');
    if(undecidedSection.querySelector('h3')?.textContent!==ut.undecidedTitle(result.undecided.total))throw Error('Visible undecided-rows heading changed');
    for(const field of result.undecided.fields){
      const el=undecidedSection.querySelector('[data-undecided-field="'+field.id+'"]');if(!el)throw Error('A field with undecided rows is no longer stated on the page: '+field.id);
      // The sentence is checked against the reader's own wording, and the rows it names are checked
      // by identity: a label alone could be shared, and a list that swapped one phoned for another
      // would still read plausibly.
      if(!el.textContent.startsWith(ut.undecidedList(field.records.map(r=>r.label))))throw Error('Visible undecided-row list changed: '+field.id);
      const named=[...el.querySelectorAll('[data-undecided-record]')].map(s=>s.dataset.undecidedRecord);
      if(canonical(named)!==canonical(field.records.map(r=>r.record).sort((a,b)=>a.localeCompare(b,'en'))))throw Error('Visible undecided rows name a different set of records: '+field.id);
      if(Number(el.dataset.undecidedCount)!==field.count)throw Error('Visible undecided-row count changed: '+field.id);
    }
    if(undecidedSection.querySelectorAll('[data-undecided-field]').length!==result.undecided.fields.length)throw Error('Visible undecided-row fields disagree with the answer');
  }else if(undecidedSection)throw Error('A page claims undecided rows the answer does not have');
  // #1489: the composed qualification is an obligation too. A page that drops the section, prints a
  // different collection, prints a different record set, or shows a value that is not the composed
  // record's own fails verification. Values are read from the page and compared to the plan's, so a
  // raised fee written on screen while the model keeps the source figure cannot pass.
  const composedSections=[...root.querySelectorAll('[data-composition]')];
  if(result.composition){for(const composed of result.composition){
    const section=composedSections.find(s=>s.dataset.composition===composed.collection.id);
    if(!section)throw Error('A qualification the answer states is no longer reachable on the page: '+composed.collection.id);
    // #1500: the heading must state which of the two situations the reader is in. The count it is
    // written from has to be the rows actually on the screen, not the plan's, or a page could print
    // "these apply" beside an empty answer and still verify.
    const answered=section.dataset.compositionAnswered;
    if(answered===undefined)throw Error('The composed section does not say whether the query above matched anything: '+composed.collection.id);
    if(Number(answered)!==rows.length)throw Error('The composed section describes a different number of matched rows than the answer shows: '+composed.collection.id);
    const title=section.querySelector('[data-composition-title]');
    if(title?.textContent!==ut.compositionTitle(composed.collection.label,rows.length))throw Error('Visible composed-qualification heading changed: '+composed.collection.id);
    const note=section.querySelector('[data-composition-note]');
    if(note&&note.textContent!==ut.compositionNote(result.collection.label,composed.collection.label,rows.length))throw Error('Visible composed-qualification note changed: '+composed.collection.id);
    const named=[...section.querySelectorAll('[data-composition-record]')].map(el=>el.dataset.compositionRecord).sort((a,b)=>a.localeCompare(b,'en'));
    if(canonical(named)!==canonical(composed.records.map(r=>r.id).sort((a,b)=>a.localeCompare(b,'en'))))throw Error('Visible composed records are a different set: '+composed.collection.id);
    for(const record of composed.records){
      const el=section.querySelector('[data-composition-record="'+record.id+'"]');if(!el)throw Error('A composed record is not on the page: '+record.id);
      assertContentReachable(el);
      const heading=el.querySelector('[data-composition-record-label]');
      if((heading?.textContent??null)!==(record.label??null))throw Error('Visible composed record name changed: '+record.id);
      for(const field of composed.fields){
        const cell=el.querySelector('[data-composition-property="'+field.id+'"]');if(!cell)throw Error('A composed field is no longer shown: '+record.id+'/'+field.id);
        assertContentReachable(cell);
        const declared=el.querySelector('[data-composition-field="'+field.id+'"]');
        if(!declared||declared.textContent.trim()!==(field.label+(field.unit?' '+field.unit:'')).trim())throw Error('Visible composed field definition changed: '+field.id);
        const expected=record.values[field.id],shown=cell.dataset.compositionNull==='true'?null:observeComposedValue(cell,field,composed,context);
        if(canonical(shown)!==canonical(expected))throw Error('Visible composed value is not the source value: '+record.id+'/'+field.id);
      }
    }
  }}
  if(composedSections.length!==(result.composition?.length??0))throw Error('The page shows composed qualifications the answer does not state');
  return {...result,...observeResources(root,context)};
}
export function verifyDOM(plan,root,context={}){
  try{return verify(obligations(plan),observe(root,context));}
  catch(e){return {ok:false,errors:[{path:'projection',message:e.message}]};}
}
export function revealEvidenceTarget(event,root){
  const link=event.target.closest('a[href^="#story-data-"]');if(!link)return;
  const target=root.ownerDocument.getElementById(link.getAttribute('href').slice(1));if(!target||!root.contains(target))return;
  for(const detail of target.querySelectorAll('.story-data-details'))detail.open=true;
}
