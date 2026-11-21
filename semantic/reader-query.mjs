// A presentation editor for the existing task query, shared by both readers.
import {queryOperators,canonical,RANGE_QUERY_OPERATOR} from './core.mjs';
import {escape} from './projection.mjs';
import {assertContentReachable} from './resources.mjs';
import {uiText,numericQueryOperators} from './ui-text.mjs';
const readerQueryScopeText=language=>uiText(language).queryScope;
const readerQueryFields=plan=>plan.kind==='discourse'?[]:plan.fields;
const readerQueryAllowed=plan=>plan.kind!=='discourse'&&(['lookup','compare'].includes(plan.task.verb)||plan.collection.total>8)&&readerQueryFields(plan).length>0;

// #1601: an empty answer has two causes that call for opposite actions, and naming the wrong one is
// worse than saying nothing -- "switch to 满足任一" is a dead end when the conditions never co-occur,
// and the reader reads a dead end as a broken page. The page can tell them apart only by asking the
// engine what the OTHER connector would return, so the caller supplies that count. With no count the
// hint names both causes rather than picking one; it never claims a direction it did not measure.
function queryStatus(plan, language, alternative) {
  const t=uiText(language),count=t.queryCount(plan.records.length,plan.collection.total),stated=Object.keys(plan.query??{}).length;
  if(plan.records.length!==0||!stated)return count;
  if(stated<2)return count+t.queryEmptySingle;
  if((plan.match??'all')==='any')return count+t.queryEmptyAnyEmpty;
  if(alternative===0)return count+t.queryEmptyNeither;
  if(typeof alternative==='number'&&alternative>0)return count+t.queryEmptyConnector(alternative);
  return count+t.queryEmptyUnknown;
}

export class ReaderQueryController{
  constructor(form,onChange,language,{countAlternative=null}={}){
    this.form=form;this.onChange=onChange;this.language=language;this.serial=0;this.value={};this.match='all';
    // #1601: the alternative count is what lets an empty answer say WHICH of the two causes applies.
    // It is a count of the same query under the other connector, computed by the caller that owns the
    // model -- the controller never guesses it and never invents a row count.
    this.countAlternative=countAlternative;
    this.t=uiText(language);
    form.onsubmit=e=>{e.preventDefault();this.changed();};
    // #1446: the upper end of a range is part of the same condition, so typing it must re-read the
    // query exactly as typing the lower end does. Leaving it out let the page show one band while the
    // answer was still computed from the previous one.
    // #1450: an extra value of the same condition is as much part of the question as the first one, so
    // typing it must re-read the query. Without this the reader fills in "or inversion" and the
    // answer never changes -- the page would be showing a different question than they asked.
    form.oninput=e=>{if(e.target.matches('[data-reader-query-value],[data-reader-query-value-upper],[data-reader-extra-value]'))this.changed();};
    form.onchange=e=>{
      if(e.target.matches('[data-reader-query-field]')){const row=e.target.closest('[data-reader-query-row]');row.querySelector('[data-reader-query-value]').value='';this.configure(row);this.syncChoices();this.changed();}
      // #1446: `between` needs a second end. The upper bound input only exists for that operator, so
      // switching the comparison shows or hides it before the query is re-read.
      if(e.target.matches('[data-reader-query-operator]')){this.configureUpper(e.target.closest('[data-reader-query-row]'));this.changed();}
      // Switching how the stated conditions combine is the reader's own act, like typing a value:
      // nothing preselects it and no case can preset it for them.
      if(e.target.matches('[data-reader-query-match]')){this.match=e.target.value;this.changed();}
    };
    form.onclick=e=>{
      if(e.target.closest('[data-reader-add-query]')){this.addRow();this.syncChoices();this.changed();}
      if(e.target.closest('[data-reader-remove-query]')){e.target.closest('[data-reader-query-row]').remove();this.syncChoices();this.changed();}
      // #1450: "replacement OR inversion" is one condition with several values of the SAME field, not a
      // second condition. A second row could never say it (fields are de-duplicated), and the connector
      // composes different fields, so the choice belongs inside the row.
      if(e.target.closest('[data-reader-add-value]')){this.addValue(e.target.closest('[data-reader-query-row]'));this.changed();}
      if(e.target.closest('[data-reader-remove-value]')){e.target.closest('[data-reader-extra-choice]').remove();this.changed();}
      if(e.target.closest('[data-reader-clear-query]')){for(const row of this.rows){row.querySelector('[data-reader-query-value]').value='';const upper=row.querySelector('[data-reader-query-value-upper]');if(upper)upper.value='';}this.changed();this.rows[0]?.querySelector('[data-reader-query-value]').focus();}
    };
  }
  get rows(){return [...this.form.querySelectorAll('[data-reader-query-row]')];}
  setBase(plan,version,{reset=false}={}){
    const signature=canonical({task:plan.task.id,collection:plan.collection?.id??null,version,fields:readerQueryFields(plan)});this.base=plan;this.version=version;
    this.form.hidden=!readerQueryAllowed(plan);
    if(reset||signature!==this.signature){this.signature=signature;this.serial=0;this.value={};this.match='all';this.form.innerHTML='';if(!this.form.hidden){this.form.innerHTML=`<div data-reader-query-rows></div><label class="reader-query-match">${this.t.matchLabel}<select name="reader-query-match" data-reader-query-match><option value="all" selected>${this.t.matchAll}</option><option value="any">${this.t.matchAny}</option></select></label><div class="reader-query-actions"><button type="button" data-reader-add-query>${this.t.addCondition}</button><button type="button" data-reader-clear-query>${this.t.clearCondition}</button></div><p data-reader-query-scope>${this.t.queryScope}</p><p role="alert" data-reader-query-error></p><p role="status" aria-live="polite" data-reader-query-status></p>`;this.addRow();}}
    if(!this.form.hidden)this.syncChoices();return this.form.hidden?{}:this.value;
  }
  // A span is asked about with one quantity too, so it gets the same single value editor
  // plus an operator select; it does not become two separate bound fields.
  numeric(field){return this.version==='0.5'&&['number','span'].includes(field.type);}
  addRow(){
    const used=new Set(this.rows.map(r=>r.querySelector('[data-reader-query-field]').value)),field=readerQueryFields(this.base).find(f=>!used.has(f.id));if(!field)return;
    const index=this.serial++,suffix=index?'-'+index:'',row=document.createElement('div');row.dataset.readerQueryRow='';row.className='reader-query-row';
    row.innerHTML=`<label>${this.t.findLabel}<select name="reader-query-field${suffix}" aria-label="${this.t.findAria}" data-reader-query-field>${readerQueryFields(this.base).map(f=>`<option value="${escape(f.id)}" ${f.id===field.id?'selected':''}>${escape(f.label)}</option>`).join('')}</select></label><input name="reader-query-value${suffix}" data-reader-query-value type="search" autocomplete="off"><input name="reader-query-value-upper${suffix}" data-reader-query-value-upper type="number" hidden><span data-reader-query-unit></span><span data-reader-extra-values></span>${index?`<button type="button" data-reader-remove-query aria-label="${this.t.removeCondition}">${this.t.removeConditionShort}</button>`:''}<button type="button" data-reader-add-value>${this.t.addValue}</button>`;
    row.dataset.querySuffix=suffix;this.form.querySelector('[data-reader-query-rows]').append(row);this.configure(row);
  }
  configure(row){
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value);if(!field)throw Error('Unknown query field');let input=row.querySelector('[data-reader-query-value]');
    if((field.type==='boolean')!==(input.tagName==='SELECT')){const replacement=document.createElement(field.type==='boolean'?'select':'input');replacement.name=input.name;replacement.dataset.readerQueryValue='';if(field.type==='boolean')replacement.innerHTML=`<option value="">${this.t.allOption}</option><option value="true">${this.t.yes}</option><option value="false">${this.t.no}</option>`;else replacement.autocomplete='off';input.replaceWith(replacement);input=replacement;}
    input.setAttribute('aria-label',field.label);let operator=row.querySelector('[data-reader-query-operator]');
    if(this.numeric(field)){if(!operator){operator=document.createElement('select');operator.name='reader-query-operator'+row.dataset.querySuffix;operator.dataset.readerQueryOperator='';operator.setAttribute('aria-label',this.t.numericAria);operator.innerHTML=queryOperators(field).map(op=>`<option value="${op}">${numericQueryOperators(this.language)[op]}</option>`).join('');input.before(operator);}input.type='number';input.step='any';input.placeholder=field.label;}
    else{operator?.remove();if(field.type!=='boolean'){input.type='search';input.placeholder=this.t.searchPlaceholder(field.label);}}
    row.querySelector('[data-reader-query-unit]').textContent=this.numeric(field)?field.unit??'':'';
    this.configureUpper(row);
  }
  // #1450: one more value for the SAME field in this row. A text/reference/boolean field can be stated
  // as a list; a numeric field cannot, because two numbers on one field already mean a bound.
  addValue(row){
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value);
    if(!field||this.numeric(field))throw Error(this.t.errorNoMoreValues);
    const holder=row.querySelector('[data-reader-extra-values]'),choice=document.createElement('span');choice.dataset.readerExtraChoice='';
    const input=document.createElement('input');input.dataset.readerExtraValue='';input.type=field.type==='boolean'?'search':'search';input.autocomplete='off';input.setAttribute('aria-label',field.label);
    const remove=document.createElement('button');remove.type='button';remove.dataset.readerRemoveValue='';remove.textContent=this.t.removeConditionShort;remove.setAttribute('aria-label',this.t.removeValueLabel(field.label));
    choice.append(input,remove);holder.append(choice);
  }
  // #1446: the second end belongs to the SAME condition, not to a second row (a field may appear once).
  // It exists only while the reader has chosen the range operator, so nothing is preset for them.
  configureUpper(row){
    const upper=row.querySelector('[data-reader-query-value-upper]');if(!upper)return;
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value),operator=row.querySelector('[data-reader-query-operator]');
    const ranged=Boolean(field&&this.numeric(field)&&operator&&operator.value===RANGE_QUERY_OPERATOR);
    upper.hidden=!ranged;upper.type='number';upper.step='any';upper.setAttribute('aria-label',this.t.rangeUpperAria(field?.label??''));
    if(!ranged)upper.value='';
  }
  syncChoices(){
    const rows=this.rows,selected=rows.map(r=>r.querySelector('[data-reader-query-field]').value);for(const row of rows){const select=row.querySelector('[data-reader-query-field]');for(const option of select.options)option.disabled=option.value!==select.value&&selected.includes(option.value);}
    this.form.querySelector('[data-reader-add-query]').disabled=rows.length>=readerQueryFields(this.base).length;
    // A single condition says nothing about how conditions combine, so the choice is only offered
    // when there is a second row to combine it with.
    const chooser=this.form.querySelector('[data-reader-query-match]');if(chooser)chooser.disabled=rows.length<2;
  }
  read(){
    const match=this.form.hidden?'all':(this.form.querySelector('[data-reader-query-match]')?.value??this.match);if(!['all','any'].includes(match))throw Error(this.t.errorBadMatch);
    this.match=match;
    if(this.form.hidden)return {};const query=Object.create(null),seen=new Set();
    for(const row of this.rows){const id=row.querySelector('[data-reader-query-field]').value,field=readerQueryFields(this.base).find(f=>f.id===id),input=row.querySelector('[data-reader-query-value]'),value=input.value;if(!field||seen.has(id))throw Error(this.t.errorDuplicateField);seen.add(id);if(input.validity?.badInput)throw Error(this.t.errorBadNumber);if(!value)continue;
      if(this.numeric(field)){const op=row.querySelector('[data-reader-query-operator]').value,number=Number(value);if(!queryOperators(field).includes(op)||!Number.isFinite(number))throw Error(this.t.errorBadCondition);
        // #1446: a range is ONE condition with two ends. Both must be stated; a reversed pair is refused
        // on the page, because an empty answer would read as "there is no such phone".
        if(op===RANGE_QUERY_OPERATOR){const upperInput=row.querySelector('[data-reader-query-value-upper]'),upper=Number(upperInput?.value);if(!upperInput?.value||upperInput.validity?.badInput||!Number.isFinite(upper))throw Error(this.t.errorBadRange);if(number>upper)throw Error(this.t.errorRangeReversed);query[id]={[op]:[number,upper]};}
        else{const rangeInput=row.querySelector('[data-reader-query-value-upper]');if(rangeInput)rangeInput.value='';query[id]={[op]:number};}
      }
      else if(field.type==='boolean'){if(!['true','false'].includes(value))throw Error(this.t.errorBadBoolean);query[id]=value==='true';}else{
        // #1450: the extra choices are the SAME condition's other values. One stated value stays a
        // plain scalar, so every existing reading and every stored query keeps its exact shape.
        const extras=[...row.querySelectorAll('[data-reader-extra-value]')].map(el=>el.value.trim()).filter(Boolean);
        query[id]=extras.length?[value,...extras]:value;
      }
    }return query;
  }
  changed(){try{this.value=this.read();this.form.querySelector('[data-reader-query-error]').textContent='';this.onChange(this.value);}catch(error){this.form.querySelector('[data-reader-query-error]').textContent=error.message;
    // #1446: a refused input must not leave the previous answer sitting there as if it answered what
    // the reader just typed. The rows stay (so their work is not thrown away) but the status says
    // plainly that they are not the answer to the current input.
    const status=this.form.querySelector('[data-reader-query-status]');status.dataset.stale='true';status.textContent=this.t.queryStale;
    this.form.querySelector('[data-reader-clear-query]').disabled=false;}}
  // The alternative is only meaningful for a reader-chosen conjunction of two or more stated
  // conditions; under `any` the answer is already the union, so there is nothing left to compare it to.
  alternative(plan){
    if(!this.countAlternative||Object.keys(plan.query??{}).length<2||(plan.match??'all')==='any')return null;
    try{return this.countAlternative(plan.query);}catch{return null;}
  }
  update(plan){
    if(this.form.hidden)return;
    const status=this.form.querySelector('[data-reader-query-status]');delete status.dataset.stale;
    status.textContent=queryStatus(plan,this.language,this.alternative(plan));
    this.form.querySelector('[data-reader-clear-query]').disabled=!Object.keys(plan.query).length;
  }
  verify(plan){
    const visibleQuery=this.read();
    if(this.form.hidden===Boolean(readerQueryAllowed(this.base))||canonical(visibleQuery)!==canonical(plan.query??{})||(this.rows.length>1&&visibleQuery&&Object.keys(visibleQuery).length>1&&(plan.match??'all')!==this.match))throw Error('Visible query and actual result disagree');if(this.form.hidden)return;
    // The chosen connector is visible text the answer depends on: a reader must be able to see which
    // one produced these rows, and the page must not be running a different one than it shows.
    const chooser=this.form.querySelector('[data-reader-query-match]');assertContentReachable(chooser);
    if(canonical([...chooser.options].map(o=>[o.value,o.textContent]))!==canonical([['all',this.t.matchAll],['any',this.t.matchAny]])||chooser.value!==(plan.match??'all')||chooser.disabled!==(this.rows.length<2))throw Error('Visible condition connector changed');
    assertContentReachable(this.form);if(this.rows.length<1||this.rows.length>readerQueryFields(this.base).length)throw Error('Invalid query rows');const fields=readerQueryFields(this.base),options=fields.map(f=>[f.id,f.label]);
    const scope=this.form.querySelector('[data-reader-query-scope]');assertContentReachable(scope);if(scope.textContent!==readerQueryScopeText(this.language))throw Error('Visible query scope changed');
    for(const row of this.rows){const select=row.querySelector('[data-reader-query-field]'),input=row.querySelector('[data-reader-query-value]'),field=fields.find(f=>f.id===select.value);assertContentReachable(select);assertContentReachable(input);
      if(canonical([...select.options].map(o=>[o.value,o.textContent]))!==canonical(options)||input.getAttribute('aria-label')!==field.label||select.disabled||input.disabled||input.readOnly)throw Error('Visible query field definition changed');
      if(field.type==='boolean'?(input.tagName!=='SELECT'||canonical([...input.options].map(o=>[o.value,o.textContent]))!==canonical([['',this.t.allOption],['true',this.t.yes],['false',this.t.no]])):(input.tagName!=='INPUT'||input.type!==(this.numeric(field)?'number':'search')))throw Error('Visible query value type changed');
      const op=row.querySelector('[data-reader-query-operator]');if(this.numeric(field)){assertContentReachable(op);if(op.disabled||canonical([...op.options].map(o=>[o.value,o.textContent]))!==canonical(queryOperators(field).map(k=>[k,numericQueryOperators(this.language)[k]])))throw Error('Visible comparison changed');}else if(op)throw Error('Unexpected comparison');
      const unit=row.querySelector('[data-reader-query-unit]');if(unit.textContent!==(this.numeric(field)?field.unit??'':''))throw Error('Visible query unit changed');if(unit.textContent)assertContentReachable(unit);
      // #1446: the second end must be visible exactly when the reader chose the range operator. A page
      // hiding an input the answer depends on, or offering one for a different comparison, is a lie.
      // #1450: every extra value the plan carries must be on screen and reachable, and no extra input
      // may exist that the plan does not use.
      const extras=[...row.querySelectorAll('[data-reader-extra-value]')];
      const stated=Array.isArray(plan.query?.[field.id])?plan.query[field.id].length-1:0;
      if(extras.length!==stated)throw Error('Visible extra values disagree with the applied query');
      for(const extra of extras){assertContentReachable(extra);if(extra.tagName!=='INPUT'||extra.disabled||extra.readOnly)throw Error('Visible extra value is not editable');}
      const upper=row.querySelector('[data-reader-query-value-upper]');if(!upper)throw Error('Missing range end input');
      const ranged=Boolean(this.numeric(field)&&op&&op.value===RANGE_QUERY_OPERATOR);
      if(upper.hidden===ranged||upper.type!=='number'||upper.getAttribute('aria-label')!==this.t.rangeUpperAria(field.label))throw Error('Visible range end changed');
      if(ranged)assertContentReachable(upper);
    }
    if(this.form.querySelector('[data-reader-query-status]').textContent!==queryStatus(plan,this.language,this.alternative(plan)))throw Error('Visible query status changed');
  }
}
