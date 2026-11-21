import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {validate,compile,obligations,verify} from './core.mjs';
import {buildReaderDocument} from './build-reader.mjs';
import {renderText} from './text-projection.mjs';
import {uiText} from './ui-text.mjs';
import {launchBrowser} from './test-browser.mjs';
const fixture=()=>({version:'0.5',id:'membership-test',label:'Membership',description:'Features belong to a product; they are not ranked.',sources:[{id:'source',url:'https://example.org/product',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'source.html',scope:'Observed feature membership.'}],concepts:[{id:'feature',label:'Feature',properties:[{id:'name',label:'Name',type:'text'},{id:'description',label:'Description',type:'text'}]}],collections:[{id:'features',label:'Features',concept:'feature',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Observed features.'},records:[{id:'a',label:'Alpha',values:{name:'Alpha',description:'Shared planning'}},{id:'b',label:'Beta',values:{name:'Beta',description:'Customer intake'}}]}],statements:[],relations:[],tasks:[{id:'inspect-features',purpose:'Inspect available features',verb:'inspect',subject:'features',fields:['name','description'],context:[],requires:[]}],assets:[],actions:[]});
const report={ok:false,gpu:"disabled",checks:[],interfaceLanguage:null};
try{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-ordering-'));let browser;
  try{
    const file=path.join(dir,'reader.html');await fs.writeFile(file,buildReaderDocument(fixture(),{policy:'analytical'}));browser=await launchBrowser();
    const {evaluate,wait,fill}=browser;await browser.send('Page.navigate',{url:pathToFileURL(file).href});await wait('Boolean(globalThis.autoFEReader)');
    assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector("tbody").append(document.querySelector("tbody tr"))');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('[...document.querySelectorAll("table tr")].forEach(row=>row.append(row.children[0]))');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector("thead tr").append(document.querySelector("thead tr").children[0])');assert.equal(await evaluate('autoFEReader.verify().ok'),false);
    await fill('#reader-policy','reading');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector(".dossiers").append(document.querySelector(".dossier"))');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector("[data-property]").style.display="none"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-property]").style.display=""');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector("dd").remove()');assert.equal(await evaluate('autoFEReader.verify().ok'),false);
    const references=fixture();references.concepts.push({id:'vendor',label:'Vendor',properties:[{id:'name',label:'Name',type:'text'}]});references.collections.push({...structuredClone(references.collections[0]),id:'vendors',label:'Vendors',concept:'vendor',records:[{id:'vendor-a',label:'One vendor',values:{name:'One vendor'}},{id:'vendor-b',label:'Two vendor',values:{name:'Two vendor'}}]});references.concepts[0].properties.push({id:'vendor',label:'Vendor',type:'reference',collection:'vendors'});references.collections[0].records.forEach((r,i)=>r.values.vendor=i?'vendor-b':'vendor-a');references.tasks[0].fields.push('vendor');references.tasks[0].verb='lookup';references.concepts[0].properties.push({id:'available',label:'Available',type:'boolean'});references.collections[0].records.forEach((r,i)=>r.values.available=i===0);references.tasks[0].fields.push('available');
    references.concepts[0].properties.push({id:'limit',label:'Limit',type:'number'});references.collections[0].records.forEach(r=>r.values.limit=null);references.tasks[0].fields.push('limit');
    const unique=path.join(dir,'unique-references.html');await fs.writeFile(unique,buildReaderDocument(references,{policy:'reading'}));await browser.send('Page.navigate',{url:pathToFileURL(unique).href});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('document.querySelectorAll("[data-reference-id]").length'),0);
    await evaluate('document.querySelector("[data-reference-label]").style.display="none"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-reference-label]").style.display=""');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    // The reader owns its interface language; take the expected wording from that same table
    // instead of hard-coding one language, so this check tests the observer rather than a locale.
    const documentLanguage=await evaluate('AUTOFE_READER.context.language');report.interfaceLanguage=documentLanguage;const unknownText=uiText(documentLanguage).unknown;
    await evaluate('document.querySelector("[data-property=limit]").textContent="not-a-number"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector("[data-property=limit]").textContent='+JSON.stringify(unknownText)+'');assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await fill('[name=reader-query-field]','available');await fill('[name=reader-query-value]','false');assert.equal(await evaluate('autoFEReader.plan.query.available'),false);assert.equal(await evaluate('autoFEReader.plan.records.length'),1);assert.equal(await evaluate('autoFEReader.verify().ok'),true);
    await evaluate('document.querySelector("[data-reference-label]").textContent="wrong vendor"');assert.equal(await evaluate('autoFEReader.verify().ok'),false);
    references.collections[1].records.forEach(r=>r.label='Same vendor');const ambiguous=path.join(dir,'ambiguous-references.html');await fs.writeFile(ambiguous,buildReaderDocument(references,{policy:'reading'}));await browser.send('Page.navigate',{url:pathToFileURL(ambiguous).href});await wait('Boolean(globalThis.autoFEReader)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);assert.equal(await evaluate('document.querySelectorAll("[data-reference-id]").length'),2);
    await evaluate('document.querySelector("[data-reference-id]").remove()');assert.equal(await evaluate('autoFEReader.verify().ok'),false);
    assert.equal(browser.exceptions.length,0);
  }finally{await browser?.close();if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('autofe-ordering-'))throw Error('Unsafe cleanup');await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
  report.checks.push({name:"CSS-hidden business facts are rejected",ok:true},{name:"unique reference labels retain exact identity while ambiguous labels require visible identifiers",ok:true});report.ok=true;report.checks.push({name:"coherent row/column permutations and missing/crossed facts",ok:true});console.log(JSON.stringify(report));
}catch(error){report.error=error.stack;throw error;}finally{await fs.writeFile(new URL("./evidence/ordering-browser-report.json",import.meta.url),JSON.stringify(report,null,2)+"\n");}
