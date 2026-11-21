import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {validate,compile,obligations,validHandoffTarget} from './core.mjs';
import {render} from './projection.mjs';
import {renderText} from './text-projection.mjs';
import {loadArtifacts} from './artifacts.mjs';
import {buildReaderDocument} from './build-reader.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=','base64');
const digest=crypto.createHash('sha256').update(png).digest('hex'),uri='sha256:'+digest;
const now='2026-11-13T00:00:00Z';
const fixture=()=>({version:'0.5',id:'artifact-test',label:'Example',description:'A sourced illustration and an externally owned next step.',sources:[{id:'source-one',url:'https://example.org/product',sha256:'a'.repeat(64),retrievedAt:now,artifact:'captured.html',scope:'Observed product description and external destination.'}],concepts:[],collections:[],statements:[{id:'main-claim',text:'A claim about the product.',source:'source-one'},{id:'other-claim',text:'An unrelated product.',source:'source-one'}],relations:[],tasks:[{id:'understand-main',purpose:'Understand the claim and continue at its provider.',verb:'understand',subject:'main-claim',fields:[],context:[],requires:[]},{id:'understand-other',purpose:'Understand another claim.',verb:'understand',subject:'other-claim',fields:[],context:[],requires:[]}],assets:[{id:'example-image',subject:{statement:'main-claim'},label:'Illustrative product example',description:'A fixed illustration, not current user state.',mediaType:'image/png',uri,source:'source-one'}],actions:[{id:'continue-registration',subject:{task:'understand-main'},purpose:'Continue registration at the provider',target:'https://example.org/register',effect:{kind:'handoff',description:'Registration continues on the external service; it is not completed here.'},source:'source-one'}]});
function temporary(fn){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'autofe-artifact-test-'));try{return fn(dir);}finally{if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('autofe-artifact-test-'))throw Error('Unsafe cleanup');fs.rmSync(dir,{recursive:true,force:true});}}
test('resources retain independent identity, purpose, source and actual semantic ownership',()=>{
  const m=fixture();assert.equal(validate(m).ok,true);const p=compile(m,'understand-main'),o=obligations(p);assert.equal(o.assets[0].subject.statement,'main-claim');assert.equal(o.actions[0].effect.kind,'handoff');
  const other=compile(m,'understand-other');assert.equal(other.assets,undefined);assert.equal(other.actions,undefined);
  for(const format of ['text','markdown']){const text=renderText(p,format);assert.ok(text.includes(uri));assert.ok(text.includes('https://example.org/register'));assert.ok(text.includes(m.actions[0].effect.description));}
});
test('unsupported content, model styling, false completion and unsafe destinations are rejected',()=>{
  for(const mutate of [m=>m.assets[0].uri='data:text/html,<script>alert(1)</script>',m=>m.assets[0].mediaType='text/html',m=>m.assets[0].position='hero',m=>m.assets[0].subject={statement:'missing'},m=>m.assets[0].source='missing',m=>m.actions[0].target='javascript:alert(1)',m=>m.actions[0].target='https://name:secret@example.org/register',m=>m.actions[0].effect.kind='registered',m=>m.actions[0].subject={record:'x'},m=>m.actions[0].id=m.assets[0].id]){const m=fixture();mutate(m);assert.equal(validate(m).ok,false);}
});
test('old model versions reject new constructs rather than silently claiming support',()=>{for(const version of ['0.2','0.3','0.4']){const m=fixture();m.version=version;assert.equal(validate(m).ok,false);}});

test('a source-provided mail recipient uses the existing handoff contract without claiming a sent message',()=>{
  const model=fixture();model.assets=[];model.actions[0].target='mailto:Overseas.RegistrationUnit@fcdo.gov.uk';model.actions[0].effect.description='Open a draft to the official help address; nothing is sent here.';
  assert.equal(validate(model).ok,true);const plan=compile(model,'understand-main');assert.equal(obligations(plan).actions[0].target,model.actions[0].target);
  const html=render(plan,'reading');assert.ok(html.includes('href="mailto:Overseas.RegistrationUnit@fcdo.gov.uk"'));assert.ok(!html.includes('target="_blank" rel="noreferrer"><span data-handoff-label>'));assert.ok(html.includes(model.actions[0].effect.description));assert.ok(renderText(plan,'markdown').includes(model.actions[0].target));
});

test('the supported email URI profile rejects extra recipients, headers, controls and ambiguous address forms',()=>{
  for(const target of ['mailto:a@example.org','MAILTO:help.desk+births@service.example.gov.uk'])assert.equal(validHandoffTarget(target),true);
  for(const target of ['mailto:','mailto:a@example.org,b@example.org','mailto:a@example.org?subject=Register','mailto:a@example.org?body=test','mailto:a@example.org#section','mailto:a%0d%0ab@example.org','mailto:a\nb@example.org','mailto:a..b@example.org','mailto:a@-example.org','mailto:a@example','mailto://a@example.org','javascript:alert(1)','https://user:password@example.org/'])assert.equal(validHandoffTarget(target),false,target);
});
test('artifact transport is external to the model and verifies bytes before rendering',()=>temporary(dir=>{
  const m=fixture(),before=JSON.stringify(m);fs.writeFileSync(path.join(dir,digest+'.png'),png);const context=loadArtifacts(m.assets,dir);assert.equal(JSON.stringify(m),before);
  for(const policy of ['reading','analytical']){const html=render(compile(m,'understand-main'),policy,false,context);assert.ok(html.includes('<img '));assert.ok(html.includes('href="https://example.org/register"'));assert.ok(html.includes(m.assets[0].description));}
  const reader=buildReaderDocument(m,{artifactsDirectory:dir});assert.ok(reader.includes('data:image/png;base64,'));assert.ok(reader.includes('"context"'));assert.throws(()=>buildReaderDocument(m),/artifact directory/);
  fs.writeFileSync(path.join(dir,digest+'.png'),Buffer.from('different bytes'));assert.throws(()=>loadArtifacts(m.assets,dir),/identity/);
}));
test('missing or mistyped asset transport is an explicit failure, never an image-shaped empty pass',()=>{
  const m=fixture(),p=compile(m,'understand-main');assert.throws(()=>render(p,'reading'),/Unresolved/);
  assert.throws(()=>render(p,'reading',false,{artifacts:{[uri]:{mediaType:'image/png',url:'javascript:alert(1)'}}}),/transport/);
});
test('record-owned destinations follow selected records and keep their collection scope',()=>{
  const m=fixture();m.concepts=[{id:'resource',label:'Resource',properties:[{id:'name',label:'Name',type:'text'}]}];
  m.collections=[{id:'resources',label:'Resources',concept:'resource',source:'source-one',coverage:{kind:'snapshot',asOf:now,description:'Observed resources.'},order:{by:'name',direction:'ascending',meaning:'By resource name.'},records:[{id:'same/id',label:'First',values:{name:'First'}},{id:'other/id',label:'Second',values:{name:'Second'}}]}];
  m.tasks.push({id:'find-resource',purpose:'Find the appropriate resource.',verb:'lookup',subject:'resources',fields:['name'],context:[],requires:[]});
  m.actions[0].subject={collection:'resources',record:'same/id'};assert.equal(validate(m).ok,true);
  const selected=compile(m,'find-resource',{name:'First'});assert.equal(selected.actions.length,1);assert.equal(compile(m,'find-resource',{name:'Second'}).actions,undefined);
  assert.equal(compile(m,'understand-main').actions,undefined);
  for(const policy of ['reading','analytical']){const html=render(selected,policy);assert.ok(html.includes('data-semantic-owner-collection="resources"'));assert.ok(html.includes('href="https://example.org/register"'));}
  m.actions[0].subject.record='missing';assert.equal(validate(m).ok,false);
});
test('presentation context changes appearance without changing business data or permitting style escape keys',()=>temporary(dir=>{
  const m=fixture(),before=JSON.stringify(m);fs.writeFileSync(path.join(dir,digest+'.png'),png);
  const light=buildReaderDocument(m,{artifactsDirectory:dir,appearance:{scheme:'light'}}),dark=buildReaderDocument(m,{artifactsDirectory:dir,appearance:{scheme:'dark'}});
  assert.ok(light.includes('data-scheme="light"'));assert.ok(dark.includes('data-scheme="dark"'));assert.equal(JSON.stringify(m),before);
  assert.throws(()=>buildReaderDocument(m,{artifactsDirectory:dir,appearance:{scheme:'dark',css:'body{display:none}'}}),/context/);
}));
