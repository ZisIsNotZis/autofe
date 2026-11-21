// Independent source rows and controlled unknown values verify both actual
// HTTP/CSP reader deliveries. Source-specific assertions stay in this checker.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {buildReaderDocument} from './build-reader.mjs';
import {createArtifactHost} from './artifact-host.mjs';
import {createApp} from './workflow/server.mjs';
import {createReadOnlyDomain} from './workflow/read-only-domain.mjs';
import {launchBrowser} from './test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),directory=await fs.mkdtemp(path.join(os.tmpdir(),'autofe-reader-query-')),evidence=path.join(root,'evidence/reader-query'),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),report={ok:false,gpu:'disabled',websitePassed:null,checks:[],scenarios:[],artifacts:{},sources:{}};let browser,host,app;
const caseRoot=path.resolve(root,'../benchmarks/cases/huawei-cn-consumer-phones'),read=async file=>JSON.parse(await fs.readFile(file)),phone=await read(path.join(caseRoot,'model.json')),oracle=await read(path.join(caseRoot,'source-oracle.json'));
const fixture={version:'0.5',id:'query-unknown-values',label:'Known answers and unknown facts',description:'Controlled type/unknown fixture, not an additional website benchmark.',sources:[{id:'source',url:'https://example.org/facts',sha256:'a'.repeat(64),retrievedAt:'2026-11-13T00:00:00Z',artifact:'fixture.json',scope:'Controlled facts.'}],concepts:[{id:'answer',label:'Answer',properties:[{id:'name',label:'Name',type:'text'},{id:'available',label:'Available',type:'boolean'},{id:'amount',label:'Amount',type:'number',unit:'CNY'}]}],collections:[{id:'answers',label:'Answers',concept:'answer',source:'source',order:{kind:'unordered'},coverage:{kind:'snapshot',asOf:'2026-11-13T00:00:00Z',description:'Controlled known and unknown answers.'},records:[{id:'yes',label:'Yes',values:{name:'Yes',available:true,amount:0}},{id:'no',label:'No',values:{name:'No',available:false,amount:100}},{id:'unknown',label:'Unknown',values:{name:'Unknown',available:null,amount:null}}]}],statements:[],relations:[],tasks:[{id:'find',purpose:'Find a known answer',verb:'lookup',subject:'answers',fields:['name','available','amount'],context:[],requires:[]}],assets:[],actions:[]};
fixture.concepts[0].properties.push({id:'__proto__',label:'Imported attribute',type:'text'});fixture.tasks[0].fields.push('__proto__');for(const r of fixture.collections[0].records)Object.defineProperty(r.values,'__proto__',{value:r.id==='yes'?'match':'other',enumerable:true,writable:true});
const files=['reader-query-browser-check.mjs','reader-query.mjs','reader-app.mjs','build-reader.mjs','artifacts.mjs','inline-json.mjs','resources.mjs','projection.mjs','discourse-projection.mjs','core.mjs','temporal.mjs','artifact-host.mjs','http-listener.mjs','test-browser.mjs','cdp-http.mjs','reader.css','lab/style.css','workflow/reading-client.mjs','workflow/server.mjs','workflow/read-only-domain.mjs','workflow/runtime-artifacts.mjs','workflow/reader.html','workflow/reader-runtime.css','workflow/contract.mjs','workflow/command-renderer.mjs','workflow/instant-input.mjs','workflow/rules.mjs'];
const fingerprint=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await fs.readFile(path.resolve(root,f)))])));
try{
  const progress=await read(path.join(caseRoot,'progress.json'));for(const[f,h]of Object.entries({...progress.sources,...progress.artifacts})){assert.equal(hash(await fs.readFile(path.resolve(caseRoot,f))),h,'Stale source-bound phone model');files.push(path.relative(root,path.resolve(caseRoot,f)));}report.sources=await fingerprint();await fs.mkdir(evidence,{recursive:true});browser=await launchBrowser();
  const {send,evaluate,wait,fill,click}=browser,check=name=>report.checks.push({name,ok:true});
  const row=n=>'[data-reader-query-row]:nth-child('+n+') ',field=n=>row(n)+'[data-reader-query-field]',value=n=>row(n)+'[data-reader-query-value]',op=n=>row(n)+'[data-reader-query-operator]';
  for(const profile of ['offline','dynamic'])for(const[name,model]of [['phone',phone],['unknown',fixture]]){
    let origin,api=profile==='offline'?'autoFEReader':'runtimeReader';
    if(profile==='offline'){const bundle=path.join(directory,profile+'-'+name);await fs.mkdir(bundle);const html=buildReaderDocument(model,{artifactsDirectory:path.resolve(root,'../benchmarks/artifacts')});await fs.writeFile(path.join(bundle,'lab.html'),html);await fs.writeFile(path.join(bundle,'manifest.json'),JSON.stringify({files:{'lab.html':hash(html)}}));host=await createArtifactHost({bundleRoot:bundle});origin=host.origin;}
    else{app=await createApp({directory:path.join(directory,profile+'-'+name),domain:createReadOnlyDomain(model),contentDirectory:path.resolve(root,'../benchmarks/artifacts'),presentation:'reader'});origin=app.origin;}
    await send('Page.navigate',{url:origin});await wait('Boolean(globalThis.'+api+'?.plan)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)',{timeout:30000});
    const plan=expression=>evaluate(api+'.plan.'+expression),verify=()=>evaluate(api+'.verify().ok'),ids=async()=>[...await plan('records.map(r=>r.id)')].sort(),expect=async expected=>{assert.deepEqual(await ids(),expected.slice().sort());assert.equal(await verify(),true,JSON.stringify(await evaluate(api+'.verify()')));};
    if(name==='phone'){
      await fill(field(1),'price');await fill(op(1),'lte');await evaluate('document.querySelector('+JSON.stringify(value(1))+').focus()');await fill(value(1),'5000');assert.equal(await evaluate('document.activeElement===document.querySelector('+JSON.stringify(value(1))+')'),true);await expect(oracle.catalog.filter(r=>r.price!==null&&r.price<=5000).map(r=>r.id));check(profile+': budget <= 5000 matches the independent 18 source rows and keeps input focus');
      await click('[data-reader-add-query]');await fill(field(2),'series');await fill(value(2),'Pura');const expected=oracle.catalog.filter(r=>r.price!==null&&r.price<=5000&&r.series.includes('Pura')).map(r=>r.id);assert.ok(expected.length>0&&expected.length<18);await expect(expected);
      for(const width of [390,1440,1920,2560])for(const policy of ['reading','analytical']){await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});await fill('#reader-policy',policy);await wait('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');await expect(expected);assert.deepEqual(await plan('query'),{price:{lte:5000},series:'Pura'});assert.equal(await evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);report.scenarios.push({profile,width,policy,query:'series + budget',records:expected.length});if(policy==='reading'&&[390,1440].includes(width)){await evaluate('scrollTo(0,0)');const bytes=Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'),file=profile+'-'+width+'.png';await fs.writeFile(path.join(evidence,file),bytes);report.artifacts[file]=hash(bytes);}}
      if(profile==='dynamic'){await click('#refresh');await wait('!runtimeReader.busy');await expect(expected);assert.deepEqual(await plan('query'),{price:{lte:5000},series:'Pura'});}check(profile+': conjunction and units survive policy/width changes and dynamic refresh');
      // #1439: the connector used to be asserted only on a controlled fixture. On the REAL phone model
      // (54 rows) it must exist once two conditions are stated, and choosing "either" must actually
      // change the answer -- an existing-but-inert control would pass a mere presence check.
      {const chooser=await evaluate('(()=>{const el=document.querySelector("[data-reader-query-match]");return el?{present:true,disabled:el.disabled,value:el.value,options:[...el.options].map(o=>o.value)}:{present:false}})()');
       assert.equal(chooser.present,true,'the connector control is missing on the real model');
       assert.equal(chooser.disabled,false,'the connector must be usable once two conditions are stated');
       assert.equal(chooser.value,'all','the connector must not be preselected away from its historical meaning');
       assert.deepEqual(chooser.options,['all','any']);
       const allIds=await ids();
       await evaluate('(()=>{const el=document.querySelector("[data-reader-query-match]");el.value="any";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
       const anyIds=await ids(),anyPlan=await plan('query');
       assert.equal(await evaluate(api+'.plan.match'),'any');
       assert.deepEqual(anyPlan,{price:{lte:5000},series:'Pura'},'the stated conditions themselves must not change');
       assert.ok(anyIds.length>allIds.length,'choosing "either" must return at least the rows of "both": all='+JSON.stringify(allIds)+' any='+JSON.stringify(anyIds));
       // Direction matters: "either" is the WIDER answer, so every row of "both" must be inside it.
       assert.ok(allIds.every(id=>anyIds.includes(id)),'"either" must never drop a row that satisfies both conditions: dropped='+JSON.stringify(allIds.filter(id=>!anyIds.includes(id)))+' all='+JSON.stringify(allIds)+' any='+JSON.stringify(anyIds));
       assert.equal(await verify(),true);
       await evaluate('(()=>{const el=document.querySelector("[data-reader-query-match]");el.value="all";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
       await expect(expected);check(profile+': on the real model the connector exists, starts on "both", and choosing "either" widens the answer without changing the stated conditions');}
      await evaluate('document.querySelector("[data-reader-query-unit]").textContent="USD"');assert.equal(await verify(),false);await evaluate('document.querySelector("[data-reader-query-unit]").textContent="CNY"');await evaluate('document.querySelector("[data-reader-query-operator] option[value=lte]").textContent="wrong bound"');assert.equal(await verify(),false);await evaluate('document.querySelector("[data-reader-query-operator] option[value=lte]").textContent="不超过"');assert.equal(await verify(),true);check(profile+': wrong visible currency or bound meaning is rejected');
      await fill(field(2),'price');assert.equal(await verify(),false);assert.ok((await evaluate('document.querySelector("[data-reader-query-error]").textContent')).includes('重复'));await fill(field(2),'series');await fill(value(2),'Pura');await expect(expected);await click(row(2)+'[data-reader-remove-query]');await expect(oracle.catalog.filter(r=>r.price!==null&&r.price<=5000).map(r=>r.id));await click('[data-reader-clear-query]');await expect(oracle.catalog.map(r=>r.id));check(profile+': duplicate fields fail explicitly; removing and clearing restore the correct source set');
      // #1601: an empty answer must name the cause that actually applies. Before this, one sentence sent
      // every empty answer to the 「查找」 box, which is the wrong act when the reader's two conditions are
      // each true of different rows. The gate is two-way, because a hint that always says "switch to
      // 满足任一" is the worse misdirection: it promises rows where there are none.
      {
        const statusText=()=>evaluate('(document.querySelector("[data-reader-query-status]")??{}).textContent??""'),
          setMatch=async v=>evaluate('(()=>{const el=document.querySelector("[data-reader-query-match]");el.value='+JSON.stringify(v)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()'),
          // #1601: `add-query` fills a row with the first field not yet used, so an earlier arm can leave
          // a third row carrying the field this arm wants. Without dropping it first, setting the second
          // row to that field is a DUPLICATE, the page correctly refuses it, and verify() fails for a
          // reason that has nothing to do with the hint -- which is what happened once here.
          resetRows=async()=>{await click('[data-reader-clear-query]');while((await evaluate('document.querySelectorAll("[data-reader-query-row]").length'))>1)await evaluate('(()=>{const rows=[...document.querySelectorAll("[data-reader-query-row]")];rows[rows.length-1].querySelector("[data-reader-remove-query]").click();})()');},
          two=async(f1,v1,f2,v2)=>{await resetRows();await fill(field(1),f1);await fill(value(1),v1);await click('[data-reader-add-query]');await fill(field(2),f2);await fill(value(2),v2);};
        // POSITIVE: Pura rows and rows priced <= 1000 both exist, but no single row is both.
        await two('series','Pura','price',null);await fill(op(2),'lte');await fill(value(2),'1000');
        const posAll=await ids(),posAllText=await statusText();assert.deepEqual(posAll,[]);assert.equal(await verify(),true);
        assert.ok(posAllText.includes('条件之间的关系'),'an empty conjunction whose rows exist under "either" must name the connector: '+posAllText);
        await setMatch('any');const posAny=await ids(),posAnyText=await statusText();assert.equal(await verify(),true);
        assert.ok(posAny.length>0,'following the hint must actually produce rows, not just words: '+JSON.stringify(posAny));
        assert.ok(posAnyText.includes(String(posAny.length)),'the hint must name the count it is talking about: '+posAnyText);
        assert.ok(posAnyText.startsWith('显示 '+posAny.length+' /')&&!posAnyText.includes('条件之间的关系'),'under "either" the answer is no longer empty, so no empty hint may be appended: '+posAnyText);
        await setMatch('all');assert.deepEqual(await ids(),[]);
        // NEGATIVE: neither condition matches any row, so switching the connector cannot help.
        await two('series','不存在的系列','name','也不存在的型号');
        const negAll=await ids(),negText=await statusText();assert.deepEqual(negAll,[]);assert.equal(await verify(),true);
        assert.ok(!negText.includes('拨到')||negText.includes('也一样是 0'),'a hint must not tell the reader to flip the connector when the flip yields nothing: '+negText);
        await setMatch('any');assert.deepEqual(await ids(),[]);assert.equal(await verify(),true);await setMatch('all');
        // SINGLE: with one stated condition the connector cannot change anything, so it must not be offered.
        await resetRows();await fill(field(1),'name');await fill(value(1),'也不存在的型号');
        const singleText=await statusText();assert.equal(await verify(),true);assert.ok(singleText.startsWith('显示 0 /'),'the single-condition arm must be empty and say so: '+singleText);
        assert.ok(!singleText.includes('条件之间的关系'),'with one condition the connector is disabled and must not be named as the fix: '+singleText);
        check(profile+': an empty answer names its real cause -- the connector only where flipping it returns rows, the condition itself otherwise');
      }
      const taskSelector=profile==='offline'?'[data-reader-task="compare-phones"]':'[data-runtime-task="compare-phones"]';await click(taskSelector);assert.deepEqual(await plan('query'),{});await fill(field(1),'wireless');await fill(op(1),'lte');await fill(value(1),'0');await expect([]);assert.equal(await plan('collection.total'),5);check(profile+': changing task clears inapplicable conditions and unknown wireless wattage cannot become zero');
    }else{
      await fill(field(1),'available');await fill(value(1),'false');await expect(['no']);await click('[data-reader-add-query]');await fill(field(2),'amount');await fill(op(2),'gte');await fill(value(2),'100');await expect(['no']);await fill(value(1),'true');await expect([]);await fill(value(2),'0');await expect(['yes']);check(profile+': boolean false, numeric zero and unknown values remain distinct under conjunction');await fill(field(1),'__proto__');await fill(value(1),'match');await expect(['yes']);check(profile+': imported property identities cannot disappear into object prototypes');
    }
    if(app){await app.close();app=null;}if(host){await host.close();host=null;}
  }
  assert.deepEqual(browser.exceptions,[]);assert.deepEqual(await fingerprint(),report.sources,'Source changed during query verification');report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await browser?.close();await app?.close();await host?.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('autofe-reader-query-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch(error){report.cleanupError=error.stack;report.ok=false;process.exitCode=1;}await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({ok:report.ok,checks:report.checks.length,scenarios:report.scenarios.length}));
