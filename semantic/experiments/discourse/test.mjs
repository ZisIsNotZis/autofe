import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {validate,compile,obligations,canonical} from '../../core.mjs';
import {validate as validateV05} from '../../compat/v05/core.mjs';
import {render} from '../../projection.mjs';
import {renderText} from '../../text-projection.mjs';
const root=new URL('../../',import.meta.url),read=p=>JSON.parse(fs.readFileSync(new URL(p,root),'utf8')),model=read('models/reflow-story.json');
test('the preserved 0.5 counterexample rejects direct understanding; the current language accepts it without a fake collection',()=>{
  assert.equal(validateV05(model).ok,false);assert.equal(validate(model).ok,true);assert.equal(model.collections.length,0);assert.equal(model.concepts.length,0);
  const plan=compile(model,'understand-reflow');assert.equal(plan.kind,'discourse');assert.equal(plan.focus,'reflow-rule');assert.ok(!('collection' in plan));assert.ok(!('records' in plan));
});
test('archived 0.5 public engine remains byte-identical',()=>{
  const manifest=read('compat/v05/manifest.json');for(const [file,hash]of Object.entries(manifest.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL('compat/v05/'+file,root))).digest('hex'),hash,file);
});
test('source bytes, normative thresholds and exception bounds have independently inspectable anchors',()=>{
  for(const s of model.sources)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(s.artifact,root))).digest('hex'),s.sha256);
  const source=fs.readFileSync(new URL(model.sources[0].artifact,root),'utf8'),at=source.indexOf('id="reflow"'),section=source.slice(at,source.indexOf('</section>',at)).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
  const width=/Vertical scrolling content at a width equivalent to (\d+)/.exec(section)?.[1],height=/Horizontal scrolling content at a height equivalent to (\d+)/.exec(section)?.[1];assert.equal(width,'320');assert.equal(height,'256');
  const main=model.statements.find(s=>s.id==='reflow-rule');assert.ok(main.text.includes(width));assert.ok(main.text.includes(height));assert.ok(section.includes('require two-dimensional layout for usage or meaning'));assert.ok(section.includes('data tables (not individual cells)'));
  const explanation=fs.readFileSync(new URL(model.sources[1].artifact,root),'utf8').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');assert.ok(explanation.includes('does not automatically extend to other content'));
});
test('relations preserve the actual exception scope and separate informative sources',()=>{
  const plan=compile(model,'understand-reflow');assert.ok(plan.relations.some(r=>r.from==='two-dimensional-exception'&&r.to==='reflow-rule'&&r.type==='qualifies'));assert.ok(plan.relations.some(r=>r.from==='local-exception'&&r.to==='two-dimensional-exception'&&r.type==='qualifies'));
  assert.equal(plan.statements.find(s=>s.id==='local-exception').source,'wcag-explanation');assert.equal(plan.statements.find(s=>s.id==='reflow-rule').source,'wcag-norm');
});
test('a common disclaimer does not pull unrelated stories into the understanding task',()=>{
  const m=structuredClone(model);m.statements.push({id:'unrelated-claim',text:'另一件无关的事。',source:'wcag-explanation'});m.relations.push({id:'same-disclaimer',type:'qualifies',from:'source-status',to:'unrelated-claim'});
  const plan=compile(m,'understand-reflow');assert.ok(!plan.statements.some(s=>s.id==='unrelated-claim'));assert.ok(!plan.relations.some(r=>r.id==='same-disclaimer'));
});
test('author array order is not a business priority or a semantic obligation',()=>{
  const m=structuredClone(model);m.statements.reverse();m.relations.reverse();assert.equal(canonical(obligations(compile(m,'understand-reflow'))),canonical(obligations(compile(model,'understand-reflow'))));
});
test('two HTML policies and both text channels retain the same statements and links',()=>{
  const plan=compile(model,'understand-reflow');assert.notEqual(render(plan,'reading'),render(plan,'analytical'));
  for(const policy of ['reading','analytical']){const html=render(plan,policy);assert.ok(!html.includes('<table>'));for(const s of model.statements)assert.ok(html.includes(s.text));for(const r of model.relations)assert.ok(html.includes('data-story-relation="'+r.id+'"'));}
  for(const format of ['text','markdown']){const text=renderText(plan,format);assert.ok(text.includes('two-dimensional-exception — qualifies → reflow-rule'));for(const s of model.statements)assert.ok(text.includes(s.text));}
});
for(const [name,change]of [
  ['record query against prose',m=>m.tasks[0].fields=['body']],['lookup against a claim',m=>m.tasks[0].verb='lookup'],['missing claim',m=>m.tasks[0].subject='missing'],['article primitive',m=>m.tasks[0].template='article'],['UI instruction on statement',m=>m.statements[0].position='hero'],
])test('rejects '+name,()=>{const m=structuredClone(model);change(m);assert.equal(validate(m).ok,false);});
test('searching properties is not invented for a statement task',()=>assert.throws(()=>compile(model,'understand-reflow',{body:'320'})));
test('another task definition is not silently treated as completed evidence',()=>{
  const m=structuredClone(model);m.tasks.push({...m.tasks[0],id:'another-task'});m.relations.push({id:'task-as-result',type:'supports',from:'another-task',to:'reflow-rule'});
  assert.equal(validate(m).ok,false);assert.throws(()=>compile(m,'understand-reflow'),/unsupported task relationships/);
});
