// An expression failure witness, not a passing website benchmark.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {validate,compile} from '../../../semantic/compat/v08/core.mjs';
import {render} from '../../../semantic/compat/v08/projection.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),benchmark=path.resolve(root,'../..');
const record=JSON.parse(fs.readFileSync(path.join(root,'case.json'),'utf8'));
const capture=JSON.parse(fs.readFileSync(path.join(benchmark,record.source.capture),'utf8'));
assert.equal(capture.ok,true);assert.equal(capture.content.url,record.source.url);
const base={version:'0.4',id:'product-understanding',label:'Product fit',description:'Understand a product and choose the next step.',sources:[{id:'source-home',url:capture.content.url,sha256:capture.views[0].document.sha256,retrievedAt:capture.at,artifact:'public-home-dom.html',scope:'Captured product statements, examples and external destinations.'}],concepts:[],collections:[],statements:[{id:'product-proposition',text:'The visitor evaluates the product for their team.',source:'source-home'}],relations:[],tasks:[{id:'evaluate-product',purpose:'Evaluate product fit and continue with a suitable next step.',verb:'understand',subject:'product-proposition',fields:[],context:[],requires:[]}]};
assert.equal(validate(base).ok,true);assert.equal(compile(base,'evaluate-product').statements.length,1);
const destination=capture.content.links.find(a=>a.href==='https://linear.app/signup');assert.ok(destination);
// Try the current vocabulary first: URLs are valid textual facts, but the
// existing projection cannot turn them into owned media or an external action.
const media=capture.content.media.find(m=>m.url?.startsWith('https:'));assert.ok(media);
const workaround=structuredClone(base);
workaround.concepts=[{id:'observed-example',label:'Observed source example',properties:[{id:'media-address',label:'Observed media source',type:'text'},{id:'registration-address',label:'Provider registration destination',type:'text'}]}];
workaround.collections=[{id:'source-examples',label:'Source example references',concept:'observed-example',source:'source-home',coverage:{kind:'snapshot',asOf:capture.at,description:'Source references observed in the product homepage.'},order:{by:'media-address',direction:'ascending',meaning:'A single source example; no sequence claim.'},records:[{id:'source-example',label:'Illustrative source reference',values:{'media-address':media.url,'registration-address':destination.href}}]}];
workaround.tasks=[{id:'inspect-example',purpose:'Understand the source example and continue at the provider.',verb:'inspect',subject:'source-examples',fields:['media-address','registration-address'],context:[],requires:[]}];
assert.equal(validate(workaround).ok,true);
const html=render(compile(workaround,'inspect-example'),'reading');
const rendered={acceptedAsText:true,mediaDisplayed:/<img\b/.test(html),registrationActionAvailable:html.includes('href="'+destination.href+'"')};
assert.equal(rendered.mediaDisplayed,false);assert.equal(rendered.registrationActionAvailable,false);
const probes=[
  {gap:'media-artifact',model:{...base,assets:[{id:'example-product',description:'An explicitly illustrative product example.',source:'source-home'}]}},
  {gap:'external-handoff',model:{...base,actions:[{id:'start-registration',purpose:'Continue registration at the product provider.',target:destination.href,subject:'product-proposition',effect:'External handoff; completion is not observed here.'}]}},
];
const results=probes.map(p=>{const result=validate(p.model);assert.equal(result.ok,false,'Current baseline unexpectedly claims to support '+p.gap);return {gap:p.gap,expressible:false,errors:result.errors};});
const source=fs.readFileSync(path.join(benchmark,record.source.capture));
const evidence={baseline:'AutoFE 0.8 / knowledge 0.4',case:record.id,websitePassed:false,captureSHA256:crypto.createHash('sha256').update(source).digest('hex'),scope:'The existing vocabulary accepts source URLs as facts but does not satisfy their media and operational obligations. Rejecting hypothetical new keys alone is not proof of a language gap.',existingComposition:rendered,results};
fs.writeFileSync(path.join(root,'baseline-failures.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({baselineGaps:results.length,websitePassed:false}));
