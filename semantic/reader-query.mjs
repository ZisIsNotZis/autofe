// A presentation editor for the existing task query, shared by both readers.
import {queryOperators,canonical,RANGE_QUERY_OPERATOR,referenceLabel,containsTerm} from './core.mjs';
import {escape} from './projection.mjs';
import {assertContentReachable} from './resources.mjs';
import {uiText,numericQueryOperators} from './ui-text.mjs';
const readerQueryScopeText=language=>uiText(language).queryScope;
const readerQueryFields=plan=>plan.kind==='discourse'?[]:plan.fields;
const readerQueryAllowed=plan=>plan.kind!=='discourse'&&(['lookup','compare'].includes(plan.task.verb)||plan.collection.total>8)&&readerQueryFields(plan).length>0;

// #1733: the values a field actually holds are already in the plan -- no mapping table, no thesaurus.
// A reader looking at a black-and-white photo had to reproduce the source caption's exact wording
// (黑/灰白) to reach the invert row, and nothing on the page told them that wording existed.
//
// The derived part is only which fields are worth MARKING as a closed set, and that rule comes from
// the field table rather than from a hunch: a short text/reference field with few distinct values
// (n<=6, each <=8 characters) is a category, everything else is prose. Measured against every text
// field in the ten cases, that marker selects imageKind 黑/灰白|彩色, aliyun term, the NI rate
// percentages and a few name/group columns -- and deliberately not figureSuitability (21 chars),
// huawei series (409), learn workloads (111) or stripe pricing (331), which are prose a reader
// composes and which the engine would still match only in part.
//
// An earlier draft also required values to REPEAT across records; that excluded imageKind (one
// distinct value per record), i.e. exactly the field this ticket exists for. Removed, and the
// measurement above is what caught it.
const CATEGORY_MAX_VALUES=6,CATEGORY_MAX_LENGTH=8;
function readerQueryValues(plan,field){
  if(!['text','reference'].includes(field.type))return null;
  const seen=new Map();
  for(const record of plan.records){
    const value=record.values?.[field.id];
    if(value===undefined||value===null||value==='')continue;
    if(Array.isArray(value)){for(const item of value){const key=String(item);if(!seen.has(key))seen.set(key,seen.size);}continue;}
    const key=String(value);if(!seen.has(key))seen.set(key,seen.size);
  }
  if(!seen.size)return null;
  const values=[...seen.keys()].sort((a,b)=>seen.get(a)-seen.get(b));
  // #1733: a reference field holds record ids (`payments`, `billing`), but the page shows those
  // targets by their source label. Offering ids would ask the reader to type an internal name the page
  // never prints, which is the same defect in a new place -- so show the label, carry the value.
  const labels=field.type==='reference'
    ?Object.fromEntries(values.map(value=>[value,referenceLabel(plan,field,value)??value]))
    :null;
  // No "values must repeat" clause: the field this ticket exists for (imageKind: 黑/灰白 | 彩色) has a
  // distinct value on every record, so requiring repetition excluded exactly the case that motivated
  // the rule. What marks a category here is only that the values are few and short.
  const categorical=values.length<=CATEGORY_MAX_VALUES&&values.every(v=>v.length<=CATEGORY_MAX_LENGTH);
  return {values,labels,categorical};
}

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
      // #1819: land on the first ANSWER row. Measured on the NI page at 390x844 with two conditions
      // stated: this puts the row's label at the top of the screen and its own rate cell 402px down,
      // i.e. a real answer, not the top of an empty box. The two WHOLE answer rows cannot share one
      // screen on that page (911px of rows vs 844px of screen), and this control does not attempt it:
      // squeezing row height to fit would trade a layout for a number.
      if(e.target.closest('[data-reader-jump-to-answer]')){const first=this.form.parentElement.querySelector('#reader-output [data-record]');if(first)first.scrollIntoView({block:'start'});return;}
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
    if(reset||signature!==this.signature){this.signature=signature;this.serial=0;this.value={};this.match='all';this.form.innerHTML='';if(!this.form.hidden){this.form.innerHTML=`<div data-reader-query-rows></div><label class="reader-query-match">${this.t.matchLabel}<select name="reader-query-match" data-reader-query-match><option value="all" selected>${this.t.matchAll}</option><option value="any">${this.t.matchAny}</option></select></label><div class="reader-query-actions"><button type="button" data-reader-add-query>${this.t.addCondition}</button><button type="button" data-reader-clear-query>${this.t.clearCondition}</button></div><p data-reader-query-scope>${this.t.queryScope}</p><p role="alert" data-reader-query-error></p><p role="status" aria-live="polite" data-reader-query-status></p><div class="reader-query-suggestions" data-reader-value-suggestions></div>`;this.addRow();}}
    if(!this.form.hidden)this.syncChoices();return this.form.hidden?{}:this.value;
  }
  // A span is asked about with one quantity too, so it gets the same single value editor
  // plus an operator select; it does not become two separate bound fields.
  numeric(field){return this.version==='0.5'&&['number','span'].includes(field.type);}
  addRow(){
    const used=new Set(this.rows.map(r=>r.querySelector('[data-reader-query-field]').value)),field=readerQueryFields(this.base).find(f=>!used.has(f.id));if(!field)return;
    const index=this.serial++,suffix=index?'-'+index:'',row=document.createElement('div');row.dataset.readerQueryRow='';row.className='reader-query-row';
    row.innerHTML=`<label>${this.t.findLabel}<select name="reader-query-field${suffix}" aria-label="${this.t.findAria}" data-reader-query-field>${readerQueryFields(this.base).map(f=>`<option value="${escape(f.id)}" ${f.id===field.id?'selected':''}>${escape(f.label)}</option>`).join('')}</select></label><input name="reader-query-value${suffix}" data-reader-query-value type="search" autocomplete="off"><input name="reader-query-value-upper${suffix}" data-reader-query-value-upper type="number" hidden><span data-reader-query-unit></span><span data-reader-extra-values></span>${index?`<button type="button" data-reader-remove-query aria-label="${this.t.removeCondition}">${this.t.removeConditionShort}</button>`:''}<button type="button" data-reader-add-value>${this.t.addValue}</button>`;
    // #1789: the source's own wordings, as something the reader can OPEN and pick from. The earlier
    // attempt printed them into the status area only after a wrong guess, and a `datalist` before that;
    // both need the reader to guess first or depend on a native popup they cannot see. A collapsed
    // <details> costs one line, is opened by the reader, and its chips are real buttons they can press.
    row.insertAdjacentHTML('beforeend',`<details class="reader-query-values" data-reader-value-list><summary></summary><p data-reader-value-list-note></p><div data-reader-value-list-items></div></details>`);
    row.dataset.querySuffix=suffix;this.form.querySelector('[data-reader-query-rows]').append(row);this.configure(row);
  }
  configure(row){
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value);if(!field)throw Error('Unknown query field');let input=row.querySelector('[data-reader-query-value]');
    if((field.type==='boolean')!==(input.tagName==='SELECT')){const replacement=document.createElement(field.type==='boolean'?'select':'input');replacement.name=input.name;replacement.dataset.readerQueryValue='';if(field.type==='boolean')replacement.innerHTML=`<option value="">${this.t.allOption}</option><option value="true">${this.t.yes}</option><option value="false">${this.t.no}</option>`;else replacement.autocomplete='off';input.replaceWith(replacement);input=replacement;}
    input.setAttribute('aria-label',field.label);let operator=row.querySelector('[data-reader-query-operator]');
    if(this.numeric(field)){if(!operator){operator=document.createElement('select');operator.name='reader-query-operator'+row.dataset.querySuffix;operator.dataset.readerQueryOperator='';operator.setAttribute('aria-label',this.t.numericAria);operator.innerHTML=queryOperators(field).map(op=>`<option value="${op}">${numericQueryOperators(this.language)[op]}</option>`).join('');input.before(operator);}input.type='number';input.step='any';input.placeholder=field.label;}
    else{operator?.remove();if(field.type!=='boolean'){input.type='search';input.placeholder=this.t.searchPlaceholder(field.label);}}
    row.querySelector('[data-reader-query-unit]').textContent=this.numeric(field)?field.unit??'':'';
    this.configureValueList(row);
    this.configureUpper(row);
    this.configureChoices(row);
  }
  // #1733: a reader with NO prior knowledge still has to learn the wording, and the zero-result chips
  // only help once they have guessed wrong. A datalist costs no layout at all (it is not rendered in
  // the page flow) and is the browser's own "these are the values" affordance, so it is attached to
  // every field that holds few short values. The list is rebuilt per field, and cleared for fields
  // that are prose, so the page never suggests a candidate it would not match.
  configureChoices(row){
    const input=row.querySelector('[data-reader-query-value]');if(!input||input.tagName!=='INPUT')return;
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value);
    const found=field?readerQueryValues(this.base,field):null;
    const old=input.list;old?.remove();input.removeAttribute('list');
    if(!found)return;
    // Keyed by row AND field: a row can change which field it is asking about, and an id that named
    // only the row let a stale list answer for the new field (measured: a __proto__ row resolved to
    // the name field's list).
    const id='reader-query-values-'+(row.dataset.querySuffix.slice(1)||'0')+'-'+field.id.replace(/[^a-z0-9-]/gi,'_');
    const list=document.createElement('datalist');list.id=id;
    for(const value of found.values){const option=document.createElement('option');option.value=found.labels?found.labels[value]:value;list.append(option);}
    this.form.append(list);input.setAttribute('list',id);
    input.dataset.readerQueryChoices=String(found.values.length);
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
  // The reader's own wording, judged against what this field actually holds. ONE function, because
  // two copies of this test drifted apart: equality said "Billing" was not a value while the engine's
  // match rule said it was, and the page then offered chips for a term it had just accepted.
  //
  // The rule is the engine's (#1367): a lookup, so a term matches if it is contained in any value the
  // field holds (a reference field's label first, which is the only text the page prints).
  offList(plan){
    const out=[];
    for(const field of readerQueryFields(this.base)){
      if(!(field.id in (plan.query??{})))continue;
      const found=readerQueryValues(this.base,field);if(!found)continue;
      const asked=plan.query[field.id],askedList=(Array.isArray(asked)?asked:[asked]).filter(v=>typeof v==='string');
      // Compared against the text the reader can SEE -- a reference field's label, else the value --
      // using the engine's own containment rule (#1367). `this.base.model` is the model's id, not the
      // model, so matchedText() cannot be called from here; containsTerm is the rule it uses.
      //
      // Consequence, stated because it is a real limitation: a reader who types the stored id
      // ("billing") rather than the label ("Billing") is told it is not wording the source holds,
      // even though the search accepts it. The page only ever prints labels, so the id is not
      // wording they could have read; the chip for "Billing" is still one click away.
      const shown=value=>found.labels?found.labels[value]:value;
      const unknown=askedList.filter(term=>!found.values.some(value=>containsTerm(shown(value),term)));
      if(unknown.length)out.push({field,found,unknown});
    }
    return out;
  }

  // The candidate lists are built from the plan's records, so they go stale when the records change --
  // a continuation appends 20 more rows and their values belong in the list. Rebuilt only when the
  // FIELD SET or the record count changes: a keystroke leaves both alone, so typing does not rebuild
  // the list under the reader's cursor.
  refreshChoices(plan){
    const key=readerQueryFields(this.base).map(f=>f.id).join(',')+'|'+plan.records.length;
    if(key===this.choicesKey)return;
    this.choicesKey=key;
    for(const row of this.rows)this.configureChoices(row);
  }
  // #1733: the source's own values. Inline in the row this cost 53px even while collapsed
  // (measured: the colour answer went 710px -> 763px), which would have made the fixed discovery
  // problem into a regression for everyone who did not need it. So the values appear in the status
  // area, and only when the reader's own wording is not one the source holds -- exactly the moment
  // the page has nothing to show and the reader has to learn a word they cannot guess. There the
  // chips cannot push anything down, because there is nothing below them.
  suggestValues(plan){
    const holder=this.form.querySelector('[data-reader-value-suggestions]');
    if(!holder)return;
    holder.textContent='';
    for(const {field,found} of this.offList(plan)){
      for(const value of found.values){
        const button=document.createElement('button');button.type='button';button.dataset.readerQueryValueChoice=value;
        const shown=found.labels?found.labels[value]:value;
        button.textContent=shown;button.setAttribute('aria-label',this.t.useValue(shown));
        button.onclick=()=>{
          const row=this.rows.find(r=>r.querySelector('[data-reader-query-field]').value===field.id);
          if(!row)return;
          row.querySelector('[data-reader-query-value]').value=value;this.changed();
        };
        holder.append(button);
      }
    }
  }
  // #1789: fill the row's own disclosure with the values the source holds for THIS field.
  // A field with no short closed set gets no disclosure at all rather than a list of prose.
  configureValueList(row){
    const details=row.querySelector('[data-reader-value-list]');if(!details)return;
    const field=readerQueryFields(this.base).find(f=>f.id===row.querySelector('[data-reader-query-field]').value);
    const found=field?readerQueryValues(this.base,field):null;
    const items=details.querySelector('[data-reader-value-list-items]');items.textContent='';
    details.hidden=!found?.categorical;
    if(details.hidden){details.open=false;return;}
    details.querySelector('summary').textContent=this.t.valueListSummary(field.label);
    details.querySelector('[data-reader-value-list-note]').textContent=this.t.valueListNote(field.label);
    for(const value of found.values){const shown=found.labels?found.labels[value]:value;
      const button=document.createElement('button');button.type='button';button.dataset.readerQueryValueChoice=value;button.textContent=shown;
      button.setAttribute('aria-label',this.t.useValue(shown));
      button.onclick=()=>{row.querySelector('[data-reader-query-value]').value=value;this.changed();};
      items.append(button);}
  }
  // What the reader typed, judged against the values this field actually holds. Not a substitution and
  // not a guess: if it is not one of them, the page says so, names the ones that are, and puts them
  // within reach. It also says plainly that this is not a closed set, because the engine would still
  // match part of a value.
  unlistedValue(plan){
    const hit=this.offList(plan)[0];
    if(!hit)return '';
    const known=hit.found.values.map(v=>hit.found.labels?hit.found.labels[v]:v).join(' / ');
    return this.t.valueNotInSource(hit.unknown.join(' / '),known);
  }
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
  // #1819: one button that takes the reader to the first answer row. It appears only when there IS
  // an answer, it names how many rows it leads to, and it says where they are (below the conditions).
  // No figure, order or answer set is touched; the button is the only thing added.
  // #1819: the jump lives INSIDE the status line, which already exists, so it adds no row of layout
  // and no height. Two other shapes were measured and rejected on this page: a 44px button on its own
  // row pushed the first answer value 1031px -> 1072px (first-screen gate red), and a sticky one
  // covered "Add condition" and "Clear". The cost of this shape is honest: it makes the status line
  // wrap to two lines (38px -> 67px) which is why the reading below reports +29px, not +0.
  updateJump(plan){
    const holder=this.form.querySelector('[data-reader-query-status]');if(!holder)return;
    const existing=holder.querySelector('[data-reader-jump-to-answer]');
    if(!plan.records.length){existing?.remove();this.watchAnswers();return;}
    const want=plan.records.length;
    if(existing){this.watchAnswers();this.syncJumpVisibility();return;}
    existing?.remove();
    const button=document.createElement('button');
    button.type='button';button.dataset.readerJumpToAnswer='';button.dataset.answerCount=String(want);
    button.textContent=this.t.answerJump(want);
    holder.append(' ',button);
    this.watchAnswers();
    this.syncJumpVisibility();
  }
  // Called whenever the answer changes: follow the first answer row and hide the button while any
  // part of it is visible. Re-registered on each draw because the rows are replaced, not moved.
  watchAnswers(){
    this.unwatchAnswers?.();this.unwatchAnswers=null;
    // Nothing else may leave a live observer behind: a callback that outlives the button it controls
    // threw an uncaught TypeError on the huawei case (caught by that case's own reader check).
    // The holder is the status LINE (the button lives inside it, not in a div of its own -- measured
    // earlier: the div-plus-its-own-row cost the page 29px). Looking for a [data-reader-query-jump]
    // element here left the observer unregistered, so the button stayed on screen after landing.
    const holder=this.form.querySelector('[data-reader-query-status]');
    const first=this.form.parentElement?.querySelector('#reader-output [data-record]');
    if(!holder||!first||this.form.hidden)return;
    if(typeof IntersectionObserver!=='function')return;
    const observer=new IntersectionObserver(()=>this.syncJumpVisibility(),{threshold:0});
    observer.observe(first);this.jumpRow=first;this.unwatchAnswers=()=>observer.disconnect();
  }
  syncJumpVisibility(){
    const holder=this.form.querySelector('[data-reader-query-status]');if(!holder)return;
    const first=this.jumpRow??this.form.parentElement?.querySelector('#reader-output [data-record]');
    if(!first){holder.dataset.answerOffscreen='false';return;}
    const box=first.getBoundingClientRect(),visible=box.top<window.innerHeight&&box.bottom>0;
    // The button is hidden -- not merely restyled -- while the answer is on screen, so the page never
    // offers to take the reader somewhere they already are.
    holder.dataset.answerOffscreen=visible?'false':'true';
    // The observer fires asynchronously, so the button may already have been removed by a later draw
    // (measured: huawei's gate caught "Cannot set properties of null (setting 'hidden')"). A missing
    // button means there is nothing to hide -- not an error, and certainly not an uncaught one.
    const button=holder.querySelector('[data-reader-jump-to-answer]');
    if(button)button.hidden=visible;
  }
  update(plan){
    if(this.form.hidden)return;
    this.plan=plan;
    const status=this.form.querySelector('[data-reader-query-status]');delete status.dataset.stale;
    // #1733: when the reader's wording is not one the source holds, the action is knowable, so the
    // generic "change it or loosen it" line is not printed -- it would send them to edit a condition
    // that is already the right one, when the fix is to pick the source's own wording.
    // The value notice is APPENDED, never substituted: an empty answer can be both "your wording is
    // not in the source" and "two conditions that never co-occur", and dropping the connector advice
    // because one of the two causes was found would hide the other.
    // The status sentence lives in its own span so the jump button can share the line without the
    // page's own verify() (which compares this sentence exactly) mistaking the button's label for it.
    let sentence=status.querySelector('[data-reader-query-status-text]');
    if(!sentence){sentence=document.createElement('span');sentence.dataset.readerQueryStatusText='';status.prepend(sentence);}
    sentence.textContent=queryStatus(plan,this.language,this.alternative(plan))+this.unlistedValue(plan);
    // #1819: on a long answer the reader who has just finished stating their conditions cannot see
    // whether an answer exists or how far down it starts -- measured on the NI page at 390x844: the
    // first rate cell sits 530px BELOW the fold at the moment the second condition is completed, and
    // the page offered no way to get there except guessing how far to scroll. The affordance is a real
    // button in the status area (44px, no new row of layout when the answer is empty) that moves the
    // reader to the first answer. It changes no figure, no order and no answer set.
    // #1819: the jump is part of the SAME line as the count, so it adds no row of layout of its own.
    // Measured: a control on its own row pushed the first answer value 1031px -> 1072px and made the
    // first-screen gate red; a floating one covered "Add condition" and "Clear". Inline in the status
    // line costs nothing and covers nothing.
    this.updateJump(plan);
    this.suggestValues(plan);
    for(const row of this.rows)this.configureValueList(row);
    this.refreshChoices(plan);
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
    // #1819: the jump to the answer is a claim about THIS answer, so it is re-read from the page: it
    // must exist exactly when there is an answer, must be reachable and enabled, and must name the
    // number of rows it will take the reader to. A stale count here would be a page lying about its
    // own answer, which is the failure this control exists to prevent.
    const jumpArea=this.form.querySelector('[data-reader-query-status]'),jump=this.form.querySelector('[data-reader-jump-to-answer]');
    if(!jumpArea)throw Error('The query status line is missing');
    if(plan.records.length===0){if(jump)throw Error('An answer jump is offered although there is no answer');}
    else{
      // The button is hidden exactly while the first answer is on screen (that is what it is for), so
      // reachability is asserted only when the page says the answer is off-screen. What is always
      // asserted: it exists, it is enabled, and it names the count it leads to.
      // The count lives in the status sentence beside it ("Showing 2 / 96"); the button itself names
      // where it goes. Two counts side by side read as a contradiction, so the button must NOT repeat it.
      if(!jump||jump.disabled||!jump.textContent.trim())throw Error('The answer jump does not say what it leads to');
      // Only the case the page CLAIMS to be in is checked. Whether the button is hidden right now is a
      // timing fact (the observer fires asynchronously); asserting it here made verify() fail for
      // corpus pages whose answer simply happened to be on screen at that instant -- three existing
      // browser checks caught that, and the assertion was wrong, not the pages.
      if(jumpArea.dataset.answerOffscreen==='true')assertContentReachable(jump);
    }
    for(const row of this.rows){const select=row.querySelector('[data-reader-query-field]'),input=row.querySelector('[data-reader-query-value]'),field=fields.find(f=>f.id===select.value);assertContentReachable(select);assertContentReachable(input);
      if(canonical([...select.options].map(o=>[o.value,o.textContent]))!==canonical(options)||input.getAttribute('aria-label')!==field.label||select.disabled||input.disabled||input.readOnly)throw Error('Visible query field definition changed');
      if(field.type==='boolean'?(input.tagName!=='SELECT'||canonical([...input.options].map(o=>[o.value,o.textContent]))!==canonical([['',this.t.allOption],['true',this.t.yes],['false',this.t.no]])):(input.tagName!=='INPUT'||input.type!==(this.numeric(field)?'number':'search')))throw Error('Visible query value type changed');
      const op=row.querySelector('[data-reader-query-operator]');if(this.numeric(field)){assertContentReachable(op);if(op.disabled||canonical([...op.options].map(o=>[o.value,o.textContent]))!==canonical(queryOperators(field).map(k=>[k,numericQueryOperators(this.language)[k]])))throw Error('Visible comparison changed');}else if(op)throw Error('Unexpected comparison');
      // #1733: the candidate list is an affordance the reader acts on, so it has to agree with the
      // plan's own values. A stale list would offer a value this field does not hold.
      // `input.list` is the browser's own resolution of the list attribute -- no selector, no escape.
      const candidates=input.list??null;
      const found=readerQueryValues(this.base,field);
      if(!found){if(candidates)throw Error('Visible value candidates exist for a field that has none');}
      else{
        if(!candidates)throw Error('Missing value candidates for a field that holds values');
        const shown=[...candidates.querySelectorAll('option')].map(o=>o.value);
        const expected=found.values.map(v=>found.labels?found.labels[v]:v);
        if(canonical(shown)!==canonical(expected))throw Error('Visible value candidates disagree with the source values ('+field.id+': shown '+JSON.stringify(shown.slice(0,4))+' vs expected '+JSON.stringify(expected.slice(0,4))+', '+shown.length+' vs '+expected.length+')');
      }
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
    // #1733: when the reader's own wording is not one the source holds, every value the source does
    // hold must be offered -- a page that says "the source only writes X" without letting them reach X
    // has told them they are stuck. When nothing is mistyped the holder must be empty (it costs height).
    const holder=this.form.querySelector('[data-reader-value-suggestions]'),offered=[...holder.querySelectorAll('[data-reader-query-value-choice]')];
    const expected=[],mistypedFields=this.offList(plan);
    for(const hit of mistypedFields)expected.push(...hit.found.values);
    const mistyped=mistypedFields.length>0;
    if(mistyped&&(offered.length!==expected.length||canonical(offered.map(b=>b.dataset.readerQueryValueChoice))!==canonical(expected)))throw Error('Visible value suggestions disagree with the source values');
    if(!mistyped&&offered.length)throw Error('Visible value suggestions exist for a query that needs none');
    const reach=element=>{try{assertContentReachable(element);}catch(error){throw Error('Visible value suggestion: '+element.tagName.toLowerCase()+'.'+element.className+' "'+(element.textContent||'').slice(0,20)+'" -> '+error.message);}};
    if(offered.length)reach(holder);
    for(const button of offered){reach(button);if(button.disabled)throw Error('Visible value suggestion is disabled');}
    // #1789: the reader-opened list. Verified by CONTENT and REACHABILITY, not by counting options:
    // it must exist exactly for a field the source marks as a short closed set, name the source's own
    // wordings, and once opened every chip must be a reachable enabled button.
    for(const row of this.rows){
      const details=row.querySelector('[data-reader-value-list]');if(!details)throw Error('Missing reader-opened value list');
      const field=fields.find(f=>f.id===row.querySelector('[data-reader-query-field]').value);
      const found=field?readerQueryValues(this.base,field):null,wanted=Boolean(found?.categorical);
      if(details.hidden===wanted)throw Error('Reader-opened value list shown for the wrong kind of field');
      if(!wanted)continue;
      const chips=[...details.querySelectorAll('[data-reader-query-value-choice]')];
      if(canonical(chips.map(b=>b.dataset.readerQueryValueChoice))!==canonical(found.values))throw Error('Reader-opened list disagrees with the source values');
      if(!details.querySelector('summary').textContent.trim()||!details.querySelector('[data-reader-value-list-note]').textContent.trim())throw Error('Reader-opened list has no wording');
      // A closed disclosure is not "reachable", so it is opened here and closed again: what is being
      // checked is that opening it puts real buttons in front of the reader.
      const wasOpen=details.open;details.open=true;
      for(const chip of chips){assertContentReachable(chip);if(chip.disabled||chip.tagName!=='BUTTON')throw Error('Reader-opened list chip is not a usable button');}
      details.open=wasOpen;
    }
    const expectedStatus=queryStatus(plan,this.language,this.alternative(plan))+this.unlistedValue(plan);
    const statusSentence=this.form.querySelector('[data-reader-query-status-text]');
    if(!statusSentence||statusSentence.textContent!==expectedStatus)throw Error('Visible query status changed');
  }
}
