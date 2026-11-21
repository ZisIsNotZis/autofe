import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';
import {guidanceExpectations, judgeDeclaredTasks, squash, fold} from './guidance-expectations.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url)),oracle=JSON.parse(await fs.readFile(new URL('./source-oracle.json',import.meta.url),'utf8'));
// The case's declared business face (declared-tasks.json) and the evidence produced by reading the
// page it renders. Before this file did that, websitePassed was false because there was no face at
// all -- an unjudgeable case, not a failing one. The expectations and the ownership judgement come
// from guidance-expectations.mjs, which accept-guidance-answers.mjs also uses, so the gate cannot
// hold a reading of the source that its own acceptance entry would contradict. Neither the verdict
// nor the evidence is hard-coded here: both are computed from a reading of the delivered page.
const declaredTasks=JSON.parse(await fs.readFile(new URL('./declared-tasks.json',import.meta.url),'utf8')),declaredTasksBytes=await fs.readFile(new URL('./declared-tasks.json',import.meta.url)),taskEvidence={},expectations=await guidanceExpectations(directory);
await checkReaderCase({directory,script:import.meta.url,declaredTasks,declaredTasksBytes,taskEvidence,scenes:[{id:'prototype',task:'understand-registration',preview:true}],inspect:async({browser,model,check})=>{
  const {evaluate}=browser,displayed=await evaluate('[...document.querySelectorAll("[data-story-statement]")].map(e=>({label:e.parentElement.querySelector("[data-story-label]").textContent,text:e.textContent}))');
  for(const section of oracle.sections){const actual=displayed.filter(row=>row.label===section.heading);assert.equal(actual.length,1,'Each source guidance group needs a distinct actual owner');for(const block of section.blocks)for(const content of block.items??[block.text])assert.ok(actual[0].text.includes(content),'A source paragraph or list member was lost or moved to another guidance context');}assert.equal(displayed.length,oracle.sections.length+1);check('all six current official guidance groups retain each source paragraph and list member in its actual context, not an old country-selection questionnaire');
  // Independent source audit: read the frozen capture itself and compare it with the rendered page, without going through source-oracle.json.
  const capturedDom=await fs.readFile(new URL('../../captures/gov-uk-register-birth-abroad/browser-2026-11-13T08-15-08-367Z/dom-1440.html',import.meta.url),'utf8');
  const bodyStart=capturedDom.indexOf('<div data-module="govspeak"'),sidebarMark=capturedDom.indexOf('gem-c-contextual-sidebar',bodyStart),bodyEnd=capturedDom.lastIndexOf('<',sidebarMark);
  assert.ok(bodyStart>0&&bodyEnd>bodyStart,'the frozen capture must still expose the official guidance body');
  const govspeak=capturedDom.slice(bodyStart,bodyEnd);
  const decodeHtml=s=>s.replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#0?39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
  const textLines=html=>decodeHtml(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi,'').replace(/<\/(p|li|h[1-6]|div|tr)>/gi,'\n').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' ')).split('\n').map(line=>line.replace(/\s+/g,' ').replace(/\s+([.,;:!?)\]])(?=\s|$)/g,'$1').trim()).filter(Boolean);
  const headings=[...govspeak.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(match=>({start:match.index,end:match.index+match[0].length,text:textLines(match[2]).join(' ')})).filter(heading=>heading.text);
  const sourceGroups=[],introHtml=govspeak.slice(0,headings.length?headings[0].start:govspeak.length);
  if(textLines(introHtml).length)sourceGroups.push({heading:null,lines:textLines(introHtml),html:introHtml});
  headings.forEach((heading,index)=>{const end=index+1<headings.length?headings[index+1].start:govspeak.length,html=govspeak.slice(heading.end,end);if(textLines(html).length)sourceGroups.push({heading:heading.text,lines:textLines(html),html});});
  assert.equal(sourceGroups.length,6,'the frozen official guidance body must still carry six current text groups');
  const squash=s=>s.replace(/\s+/g,' ').trim(),fold=s=>squash(s).toLowerCase().replace(/\s+([.,;:!?)\]])(?=\s|$)/g,'$1');
  const sourceOwners=sourceGroups.map(group=>{const first=squash(group.lines[0]),matches=model.statements.filter(statement=>squash(statement.text).includes(first));assert.equal(matches.length,1,'the frozen passage opening "'+first.slice(0,56)+'…" must belong to exactly one statement');if(group.heading)assert.equal(squash(matches[0].label),squash(group.heading),'a statement label must still be its frozen section heading');return {id:matches[0].id,lines:group.lines,html:group.html};});
  assert.equal(new Set(sourceOwners.map(group=>group.id)).size,6,'each frozen source group must own a distinct statement');
  for(const group of sourceOwners){const shown=fold(await evaluate('document.querySelector(\'[data-story-statement="'+group.id+'"]\').textContent'));for(const line of group.lines)assert.ok(shown.includes(fold(line)),'the '+group.id+' statement must still carry the frozen source line "'+line.slice(0,60)+'"');}
  check('each rendered guidance statement still carries every line of its frozen source passage, resolved straight from the captured DOM');
  const pageOrigin='https://www.gov.uk/register-birth-abroad',resolveHref=href=>new URL(decodeHtml(href.trim()),pageOrigin).href;
  const sourceLinks=sourceOwners.flatMap(group=>[...group.html.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map(match=>({owner:group.id,label:textLines(match[2]).join(' '),target:resolveHref(match[1])})));
  assert.equal(sourceLinks.length,4,'the frozen source body must still offer exactly four destinations');
  const renderedLinks=await evaluate('[...document.querySelectorAll("[data-handoff]")].map(e=>({target:e.querySelector("a").getAttribute("href"),owner:e.closest("[data-semantic-owner]").dataset.semanticOwnerId,label:(e.querySelector("[data-handoff-label]")?.textContent??"").trim(),targeted:e.querySelector("a").hasAttribute("target")}))');
  assert.equal(renderedLinks.length,4,'the rendered page must keep all four source destinations');
  sourceLinks.forEach((link,position)=>{const shown=renderedLinks[position],where='source destination #'+(position+1);assert.ok(shown,where+' must still be rendered in source order');assert.equal(resolveHref(shown.target),link.target,where+' must resolve to the frozen source href, not a replacement');assert.equal(shown.owner,link.owner,where+' must stay in the guidance context where the frozen source places it');if(!link.target.startsWith('mailto:'))assert.equal(fold(shown.label),fold(link.label),where+' must keep the frozen source visible purpose');});
  const publishedAddresses=sourceLinks.filter(link=>link.target.startsWith('mailto:'));
  assert.ok(publishedAddresses.length,'the frozen source must still publish a native email address');
  for(const address of publishedAddresses){const shown=renderedLinks.find(link=>resolveHref(link.target)===address.target);assert.ok(shown,'the published help address '+address.target+' must remain a real handoff');assert.equal(shown.targeted,false,'the published help address must stay a native mail handoff without a browser target');}
  check('all four destinations, their order and their guidance owners match the frozen captured source directly, and the published help address stays a native mail handoff');
  // #879: derived from the frozen source, not from today's wording. Every fee, duration and date the
  // source states belongs to the guidance section the source puts it in: it must appear under exactly
  // that section's rendered statement and under no other. Values are normalised before comparing
  // (trailing punctuation, thousands separators, £/GBP, .00), so "£150." and "£150" are one value and
  // an amount that was moved is still seen as moved. This replaces the literal phrase pins that :8/:24
  // already cover line by line, and that turned a legitimate source update into a false positive.
  const MONTH={january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12},num=s=>Number(String(s).replace(/[\s,]/g,''));
  // #900 F3: the unit kind is part of the identity. '5 working days' and '5 certificate' are not the
// same figure and must not normalise to the same token; that collapse is what let a unit swap pass.
const DURATION=/^(?:working )?(?:days?|weeks?|months?|hours?)$/i,COUNT=/^certificates?$/i,figuresOf=text=>{const out=[];for(const m of text.matchAll(/£\s?(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*)\s*(?:GBP|pounds?)\b|(\d[\d,]*)\s+((?:working )?(?:days?|weeks?|months?|hours?|certificates?))\b|\b(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})\b/g)){if(m[1]!==undefined)out.push('GBP'+num(m[1]));else if(m[2]!==undefined)out.push('GBP'+num(m[2]));else if(m[3]!==undefined)out.push((DURATION.test(m[4])?'DUR':COUNT.test(m[4])?'CNT':'UNIT')+num(m[3]));else out.push(m[7]+'-'+String(MONTH[m[6].toLowerCase()]??0).padStart(2,'0')+'-'+String(Number(m[5])).padStart(2,'0'));}return out;};
const unitKindOf=text=>{const kinds=[];for(const m of text.matchAll(/\b(?:takes?|taking|lasts?|lasting|within|after|allow|allows)\b[^.;:]{0,40}?\b(\d[\d,]*)\s+((?:working )?(?:days?|weeks?|months?|hours?|certificates?))\b/gi))kinds.push({verb:m[0].slice(0,24).trim(),value:Number(m[1].replace(/,/g,'')),unit:m[2],kind:DURATION.test(m[2])?'DUR':COUNT.test(m[2])?'CNT':'UNIT'});return kinds;};
// The reverse direction of the unit rule, which unitKindOf alone cannot see: a duration verb must
// not govern money, and a cost verb must not govern a duration or a count.
const misspelledKindOf=text=>{const out=[];for(const m of text.matchAll(/\b(takes?|taking|lasts?|lasting|within|allow|allows)\b[^.;:]{0,40}?£\s?(\d[\d,]*(?:\.\d{1,2})?)/gi))out.push({expected:'DUR-verb',saw:'money',phrase:(m[1]+' £'+m[2]).slice(0,40)});for(const m of text.matchAll(/\b(?:costs?|costing|pays?|paid|charges?|fee)\b[^.;:]{0,60}?(\d[\d,]*)\s+((?:working )?(?:days?|weeks?|months?|hours?|certificates?))/gi))out.push({expected:'money-verb',saw:'quantity',phrase:(m[0]).slice(0,44)});return out;};
  const labelById=Object.fromEntries(model.statements.map(statement=>[statement.id,squash(statement.label)])),ownerOfHeading=Object.fromEntries(sourceOwners.map(group=>[labelById[group.id],group.id]));
  const statedText=await evaluate('Object.fromEntries([...document.querySelectorAll("[data-story-statement]")].map(e=>[e.dataset.storyStatement,e.textContent.replace(/\\s+/g," ").trim()]))'),carriedBy=Object.fromEntries(Object.entries(statedText).map(([id,text])=>[id,figuresOf(text)]));
  const expected=new Map();
  for(const section of oracle.sections){const owner=ownerOfHeading[squash(section.heading)];assert.ok(owner,'the source section "'+section.heading+'" must still resolve to a rendered guidance statement');for(const block of section.blocks)for(const content of block.items??[block.text])for(const figure of figuresOf(content)){if(!expected.has(figure))expected.set(figure,new Set());expected.get(figure).add(owner);}}
  assert.ok(expected.size>0,'the frozen source must still state at least one fee, duration or date');
  for(const [figure,owners] of expected){const carried=Object.keys(carriedBy).filter(id=>carriedBy[id].includes(figure)).sort(),wanted=[...owners].sort();assert.deepEqual(carried,wanted,'a fee, duration or date the frozen source states must sit under exactly the guidance section the source gives it: '+figure+' is in the source under '+JSON.stringify(wanted)+' but the page carries it under '+JSON.stringify(carried));}
  check('every fee, duration and date the frozen source states is carried by the guidance statement the source gives it and by no other, after normalising £/GBP, thousands separators, .00 and trailing punctuation');
  // #900 F2: no fabrication, the reverse direction of the rule above. F1 asks whether each value the
  // SOURCE states sits in the right place. It never asked whether a value or a sentence the PAGE states
  // exists in the source at all, so an invented fee and an invented obligation both passed (measured:
  // arms 3 and 4, 10 checks, ok true). Everything the page renders must be traceable to the frozen body.
  const sourceFigures=new Set([...expected.keys()]);
  const fabricated=[];
  for(const id of Object.keys(statedText))for(const figure of new Set(carriedBy[id]??[]))if(!sourceFigures.has(figure))fabricated.push({statement:id,figure});
  assert.deepEqual(fabricated,[],'a page value the frozen source never states is an invention, not a preserve: '+JSON.stringify(fabricated));
  // Each rendered guidance statement is its source passage and nothing else. List items are joined with
  // '; ' and a terminal full stop by the model builder, so those are the only permitted residue.
  const residueOf=(shown,lines)=>{let rest=fold(shown);for(const line of [...lines].sort((a,b)=>fold(b).length-fold(a).length))rest=rest.split(fold(line)).join(' ');return rest.replace(/[\s;:,.·-]+/g,' ').trim();};
  for(const group of sourceOwners){const shown=await evaluate('document.querySelector('+JSON.stringify('[data-story-statement="'+group.id+'"]')+').textContent'),rest=residueOf(shown,group.lines);assert.equal(rest,'','the '+group.id+' statement renders prose the frozen source does not state: "'+rest.slice(0,120)+'"');}
  check('nothing the page renders is invented: every figure and every sentence is traceable to the frozen source body, and the page adds no obligation the source does not state');
  // #900 F3: a figure's unit must agree with the verb that governs it. A source edit moves the source
  // and the page together, so this cannot be asked of the source; it is asked of the frozen wording.
  const dimensionFaults=[];
  for(const [id,text] of Object.entries(statedText)){
    for(const seen of unitKindOf(text))if(seen.kind!=='DUR')dimensionFaults.push({statement:id,expected:'DUR',saw:seen.kind,unit:seen.unit,phrase:seen.verb});
    // The reverse direction: money must not be governed by a duration verb, and a duration or count
    // must not be governed by a cost verb. Without this, "takes £150" and "costs 5 days" pass.
    for(const seen of misspelledKindOf(text))dimensionFaults.push({statement:id,expected:seen.expected,saw:seen.saw,phrase:seen.phrase});
  }
  assert.deepEqual(dimensionFaults,[],'a quantity must keep the unit class of the verb that governs it (how long -> a duration, what it costs -> money): '+JSON.stringify(dimensionFaults));
  check('every quantity keeps the unit class its governing verb asks for: how-long statements stay durations, cost statements stay money');
  const observed=await evaluate('[...document.querySelectorAll("[data-handoff]")].map(e=>({id:e.dataset.handoff,target:e.querySelector("a").getAttribute("href"),owner:e.closest("[data-semantic-owner]").dataset.semanticOwnerId}))');assert.equal(observed.length,4);for(const link of oracle.links){const action=model.actions.find(a=>a.target===link.target),actual=observed.find(a=>a.target===link.target);assert.ok(actual);assert.equal(actual.owner,action.subject.statement);}check('all four official destinations retain their actual application, translation, passport or help context');
  const mail=oracle.links.find(a=>a.target.startsWith('mailto:'));assert.equal(await evaluate('document.querySelector(\'a[href^="mailto:"]\').hasAttribute("target")'),false);assert.ok((await evaluate('document.querySelector(\'a[href^="mailto:"]\').closest("[data-handoff]").textContent')).includes('no message is sent'));check('the public help address is a real native mail handoff without sending or opening an email application during verification');
  await evaluate('document.querySelector(\'a[href^="mailto:"]\').setAttribute("href","mailto:wrong@example.org")');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('document.querySelector(\'a[href="mailto:wrong@example.org"]\').setAttribute("href",'+JSON.stringify(mail.target)+')');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('a wrong actual recipient fails despite preserving the original visible help purpose');
  await evaluate('globalThis.help=document.querySelector(\'a[href^="mailto:"]\').closest("[data-handoff]");globalThis.helpOwner=help.parentElement;document.querySelector("#story-node-online-application").append(help)');assert.equal(await evaluate('autoFEReader.verify().ok'),false);await evaluate('helpOwner.append(help)');assert.equal(await evaluate('autoFEReader.verify().ok'),true);check('moving the help action under the application process fails semantic ownership');
  // #879: derived from the frozen source. The probe mutates a sentence the source still carries and that the
  // page still renders, and it says so when it cannot — the old form did a .replace on wording a legitimate
  // update had removed, silently changed nothing, and then asserted the unchanged page must be invalid (the
  // second false positive). Preference order: a phrase about whether this step itself is optional first, then
  // any negation the source still states. When the source states none, it skips and prints why.
  const OPTIONALITY=[/\bdo not need to\b/i,/\bdo not have to\b/i,/\bnot required\b/i,/\bdoes not (?:need|require)\b/i,/\boptional\b/i,/\bdo not need\b/i],ANY_NEGATION=/\bdo not\b|\bdoes not\b|\bnot required\b|\boptional\b/i;
  const POSITIVE_OF={'do not need to':'need to','do not need':'need','do not have to':'have to','not required':'required','does not need':'needs','does not require':'requires','optional':'compulsory','do not':'must','does not':'does'};
  const negCandidates=[];
  for(const group of sourceOwners)for(const line of group.lines){const text=line.match(ANY_NEGATION);if(!text)continue;const optionality=OPTIONALITY.map(pattern=>line.match(pattern)).find(Boolean);negCandidates.push({group,line,phrase:(optionality??text)[0],optionality:Boolean(optionality)});}
  negCandidates.sort((a,b)=>Number(b.optionality)-Number(a.optionality));
  const chosen=negCandidates.find(candidate=>squash(candidate.group.lines.join(' ')).length&&candidate.group&&candidate.phrase);
  if(!chosen){console.log('#879 :41 skipped — the frozen source states no negation or optionality phrase on this revision, so there is no sentence to turn into a requirement');check('the frozen source states no optionality or negation phrase to turn into a requirement on this source revision (nothing to prove here)');}
  else{const key=chosen.phrase.toLowerCase(),positive=POSITIVE_OF[key]??POSITIVE_OF[key.replace(/ to$/,'')];assert.ok(positive,'the source phrase "'+chosen.phrase+'" needs a known positive rewrite');const target=chosen.group.id;
    const mutated=await evaluate('(()=>{const e=document.querySelector(\'[data-story-statement="'+target+'"]\'),before=e.textContent;e.textContent=before.replace('+JSON.stringify(chosen.phrase)+','+JSON.stringify(positive)+');return e.textContent!==before;})()');
    assert.ok(mutated,'the source phrase "'+chosen.phrase+'" is not in the rendered '+target+' statement, so this probe would prove nothing');
    assert.equal(await evaluate('autoFEReader.verify().ok'),false,'turning a source negation into its positive cannot pass source preservation');
    await browser.fill('#reader-policy','reading');assert.equal(await evaluate('autoFEReader.verify().ok'),true,'restoring the source wording must pass again');
    check('the phrase that makes this step optional in the frozen source ("'+chosen.phrase+'") cannot be turned into its positive and still pass source preservation');}
  // The declared business face, judged from what the page shows. Both reader policies are the
  // reader's own control and each must give the same answer to the same question; the reading is
  // taken from [data-story-statement], i.e. the visible paragraphs a person reads, not the page's
  // own plan or model. A verdict that cannot be read off the screen is not evidence.
  const readStatements=async()=>evaluate('[...document.querySelectorAll("[data-story-statement]")].map(e=>({id:e.dataset.storyStatement,label:e.closest("article").querySelector("[data-story-label]")?.textContent?.trim()??null,text:e.textContent}))');
  const policyResults={};
  for(const policy of ['reading','analytical']){
    await browser.fill('#reader-policy',policy);
    const statements=await readStatements(),verdict=judgeDeclaredTasks(expectations,{statements,verified:await evaluate('autoFEReader.verify().ok')});
    policyResults[policy]=verdict;
    for(const [id,task]of Object.entries(verdict.tasks))taskEvidence[id]={status:task.ok?'passed':'failed',evidence:{...(taskEvidence[id]?.evidence??{}),policies:{...(taskEvidence[id]?.evidence?.policies??{}),[policy]:task.ok?'passed':'failed'},reading:{policy,...task.evidence},...(task.reasons.length?{reasons:task.reasons}:{})}};
  }
  // A reader can switch policy; if the two policies answer the same question differently, neither
  // answer is adopted here -- the mismatch is recorded and the case stays unverified.
  const statuses=policy=>Object.fromEntries(Object.entries(policy.tasks).map(([id,task])=>[id,task.ok?'passed':'failed']));
  if(JSON.stringify(statuses(policyResults.reading))!==JSON.stringify(statuses(policyResults.analytical)))for(const id of Object.keys(policyResults.reading.tasks))taskEvidence[id]={status:'failed',evidence:{reason:'the two reader policies give different answers to the same declared task',reading:statuses(policyResults.reading),analytical:statuses(policyResults.analytical)}};
  await browser.fill('#reader-policy','reading');
  // The gate must be able to fail on the same reading: a page whose visible processing time lost its
  // lower bound cannot pass the fee/time task. The paragraph is edited in the DOM and the policy is
  // switched back, which re-renders from the untouched model -- so the model stays legal and only the
  // answer was wrong. Then the restored page must pass again.
  const bound=expectations.phrases.find(entry=>entry.kind==='duration-bound').phrase;
  const degraded=await evaluate('(()=>{const e=[...document.querySelectorAll("[data-story-statement]")].find(e=>e.textContent.includes('+JSON.stringify(bound)+'));if(!e)return null;e.textContent=e.textContent.replace(/at least(\\s)/i,"$1");return e.textContent})()');
  assert.ok(degraded,'the rendered page no longer carries the processing-time bound, so this probe would prove nothing');
  assert.equal(judgeDeclaredTasks(expectations,{statements:await readStatements(),verified:true}).tasks['budget-fees-and-processing-time'].ok,false,'dropping the visible lower bound must fail the fee/time task');
  await browser.fill('#reader-policy','reading');assert.equal(await evaluate('autoFEReader.verify().ok'),true,'the delivered page must still verify once the probe is undone by the re-render');
  check('the declared fee/time task cannot pass on a page whose visible processing time lost its lower bound');
}});
