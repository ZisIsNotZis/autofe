// Business-task acceptance for sspai-com-post-102392: the choice the article exists to support.
//
//   node benchmarks/cases/sspai-com-post-102392/accept-adaptation-choice.mjs
//   node ... --page <prototype.html>     # judge another built page through the same controls
//   node ... --red-arm-rule              # re-bake a legal page whose method statements are replaced
//                                        # by keyword-template sentences -> must exit 1 (rule 2)
//   node ... --red-arm-optional          # re-bake a legal page that drops "optional" from
//                                        # darksrcset -> must exit 1 (rule 3)
//
// Criteria: accept-adaptation-choice.criteria.md (frozen before this file existed).
// The decision judged: the reader has a COLOUR, ordinary-resolution photo and must pick one of the
// two night-mode adaptation methods and write the matching URL parameter.
//
// Every expectation is re-derived from frozen material a third party can read:
//   artifacts.json     -- the article's own figure captions (source prose),
//   transcriptions.json-- the human transcription of the inspected images,
//   the captured DOM   -- the source's own prose, for which words it does and does not use.
// Nothing under semantic/ is imported and model.json is only ever re-baked for a red arm, never
// read for an expectation.
//
// Exit 0 = the decision is supported. Exit 1 = it is not (failures name the rule and the visible text).
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const benchmark = path.resolve(directory, '../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const TASK = 'understand-adaptation';
const LOOKUP = 'find-image-parameter';
const ARG_PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : null;
const RED_ARM = process.argv.includes('--red-arm-rule') ? 'rule' : process.argv.includes('--red-arm-optional') ? 'optional' : process.argv.includes('--red-arm-order') ? 'order' : null;
const METHOD_LABEL = {inversion: '反色', replacement: '替换'};

// ---------------------------------------------------------------- source side (no implementation)
const artifacts = JSON.parse(await fs.readFile(path.join(directory, 'artifacts.json'), 'utf8'));
const transcriptions = JSON.parse(await fs.readFile(path.join(directory, 'transcriptions.json'), 'utf8'));
const caseDefinition = JSON.parse(await fs.readFile(path.join(directory, 'case.json'), 'utf8'));
const capture = JSON.parse(await fs.readFile(path.join(benchmark, caseDefinition.source.capture), 'utf8'));
const domFile = path.join(benchmark, path.dirname(caseDefinition.source.capture), 'dom-1440.html');
const prose = (await fs.readFile(domFile, 'utf8'))
  .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ')
  .replace(/<[^>]+>/g, '\n')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// The source's own suitability wording lives in the two RESULT figures' captions (.json), e.g.
// 「在 Dark Mode 时显示指定的图片（一般适合彩色图片）」. Derive colour->method, never list it.
const resultCaptions = artifacts.filter(a => a.purpose === 'result' && /一般适合/.test(a.caption));
const colourHedge = resultCaptions.map(a => {
  const method = a.method.includes('反色') ? 'inversion' : a.method.includes('替换') ? 'replacement' : null;
  const subject = /（一般适合(.+?)图片）/.exec(a.caption)?.[1] ?? null;
  return {asset: a.id, method, subject, caption: a.caption};
}).filter(x => x.method && x.subject);
const colourMethod = colourHedge.find(x => /彩/.test(x.subject));
if (!colourMethod) throw Error('the frozen captions no longer say which method suits colour images, so the decision cannot be judged');

// What the source PROSE is allowed to be called: it uses 适合 (general suitability) and never 推荐 for
// choosing a method, and it never attaches 特别 to a method. (特别适合 appears only inside the 反色
// syntax image, which the article's own text calls 一般适合.) These are counted, not assumed.
const proseRecommends = (prose.match(/推荐/g) ?? []).length;
const proseRecommendsChoosingAMethod = prose.split(/[。！？\n]/).filter(s => /推荐/.test(s) && /(反色|替换|图片)/.test(s)).length;
const proseSaysSpeciallySuits = (prose.match(/特别适合/g) ?? []).length;
const proseSaysGenerallySuits = (prose.match(/一般适合/g) ?? []).length;
if (proseSaysGenerallySuits < 2) throw Error('the frozen prose no longer hedges both methods with 一般适合, so rule 2 cannot be judged');

// The parameter the reader must be able to write for an ordinary-resolution colour photo:
// the replacement example, and the high-DPI one, from the human transcription.
const replacementExample = transcriptions.parameters.find(p => p.method === 'replacement' && !/set/.test(p.name));
const optionalExample = transcriptions.parameters.find(p => /可选/.test(p.usage ?? ''));
if (!replacementExample) throw Error('the transcription no longer carries an ordinary replacement example');
if (!optionalExample) throw Error('the transcription no longer marks any parameter as optional, so rule 3 cannot be judged');

// ---------------------------------------------------------------- page side
let page = ARG_PAGE ? await fs.readFile(path.resolve(ARG_PAGE)) : await fs.readFile(path.join(directory, 'prototype.html'));
if (RED_ARM) {
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const byId = id => model.statements.find(s => s.id === id);
  if (RED_ARM === 'rule') {
    // A keyword-template page: every fact is still present and the model still validates, but the
    // sentences are what a rule/lookup table would emit. If this page passes, the acceptance is
    // judging row presence, not the source's meaning.
    for (const [id, text] of [['invert-method', '黑白灰图片用反色方式。'], ['replacement-method', '彩色图片用替换方式。']]) {
      const statement = byId(id);
      if (!statement) throw Error(`red arm: statement ${id} not found -- refusing to guess`);
      statement.text = text;
    }
  } else if (RED_ARM === 'order') {
    // #1544's arm is applied below, on the loaded page: the boundary article is moved back ahead of the
    // statements that answer the reader, which is the shape the supervisor measured. Which statement is a
    // pure boundary is computed from the model's own relations, never named here.
  } else {
    for (const record of model.collections.find(c => c.id === 'image-parameters').records) {
      if (record.values.name === optionalExample.name) record.values.usage = String(record.values.usage).replace(/可选/gu, '');
    }
  }
  page = Buffer.from(buildReaderDocument(model, {appearance: {scheme: 'light'}, artifactsDirectory: path.join(benchmark, 'artifacts')}), 'utf8');
}

let browser, host, temporary, observed = null, unreachable = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-sspai-choice-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait} = browser;
  // The supervisor measured at 390x844. Fix the viewport so the reported depth names one concrete
  // device rather than whatever height this browser happened to open with.
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  await browser.click(`[data-reader-task=${TASK}]`);
  if (RED_ARM === 'order') {
    // Put the scope note back ahead of the statements that answer the reader, the way the supervisor
    // measured it. The model, the relations, the sources and the page's own verify() are untouched; the
    // ONLY difference from the delivered page is which statement the reader meets first, so a failure here
    // can only come from the reading-order judgement.
    // Which article is the boundary is computed here from the page's own declared relations, the same way
    // rule 4 computes it, so the arm cannot drift from the rule it is meant to exercise.
    const moved = await evaluate(`(()=>{const out=document.querySelector('#reader-output');
      const holder=out.querySelector('.story-statements');
      const articles=[...holder.children];
      const model=AUTOFE_READER.model;
      const task=model.tasks.find(t=>t.id===${JSON.stringify(TASK)});
      const has=(type,from,to)=>model.relations.some(r=>r.type===type&&r.from===from&&r.to===to);
      const bounds=model.statements.filter(s=>has('qualifies',s.id,task.subject)&&!has('explains',s.id,task.subject)).map(s=>s.id);
      const articleFor=id=>articles.find(a=>a.getAttribute('data-semantic-owner-id')===id);
      const targets=bounds.map(articleFor).filter(Boolean);
      const firstOther=articles.find(a=>!targets.includes(a));
      for(const target of targets)holder.insertBefore(target,firstOther);
      return {bounds,movedCount:targets.length,orderAfter:[...holder.children].map(a=>a.getAttribute('data-semantic-owner-id'))};})()`);
    if (!moved.bounds.length) throw Error('red arm: the model has no statement that only bounds this task subject, so the arm would be empty');
    const verifyStillOk = await evaluate('autoFEReader.verify().ok');
    if (verifyStillOk !== true) throw Error('red arm is not a legal page: verify() says false, so a failure would not isolate the order judgement');
  }
  // Rule 1/2 are judged on the scene the reader who is choosing actually lands on.
  const choice = await evaluate(`(()=>{const out=document.querySelector('#reader-output');
    const statements=[...out.querySelectorAll('[data-story-statement]')].map(el=>({id:el.dataset.storyStatement,text:el.textContent.replace(/\\s+/g,' ').trim(),
      sourceHref:[...out.querySelectorAll('[data-statement-source]')].find(a=>a.dataset.statementSource===el.dataset.storyStatement)?.getAttribute('href')??null}));
    const captions=[...out.querySelectorAll('[data-asset]')].map(el=>({id:el.dataset.asset,caption:el.closest('figure')?.querySelector('figcaption')?.textContent.replace(/\\s+/g,' ').trim()??null}));
    // #1544: the order the reader meets the statements in, plus the qualifying cues the page renders.
    // Read off the rendered page so a re-baked red arm is judged on what it actually shows.
    const order=[...out.querySelectorAll('[data-semantic-owner=statement]')].map(n=>({id:n.getAttribute('data-semantic-owner-id'),top:Math.round(n.getBoundingClientRect().top+window.scrollY)}));
    const boundsCues=[...out.querySelectorAll('[data-qualification-context]')].map(el=>({relation:el.getAttribute('data-qualification-context'),owner:(el.closest('[data-semantic-owner-id]')||{}).getAttribute?.('data-semantic-owner-id')??null,targetText:el.querySelector('a')?.textContent.trim()??null}));
    // Phenomena only: where the answering statement and the literal line sit relative to the viewport.
    const answerEl=[...out.querySelectorAll('[data-story-statement]')].find(p=>/彩/.test(p.textContent));
    const literalEl=[...out.querySelectorAll('*')].find(el=>el.children.length===0&&el.textContent.includes(${JSON.stringify(replacementExample.example)}));
    const depth=el=>{if(!el)return null;const box=el.getBoundingClientRect();return {top:Math.round(box.top+window.scrollY),screens:+(Math.round(box.top+window.scrollY)/window.innerHeight).toFixed(2)}};
    const pixels={viewport:window.innerHeight,answer:depth(answerEl),literal:depth(literalEl)};
    return {statements,captions,order,boundsCues,pixels,taskSubject:out.querySelector('[data-story-task]')?.getAttribute('data-story-task')??null,text:out.innerText.replace(/\\s+/g,' ').trim(),verify:autoFEReader.verify()};})()`);
  // Rule 1/3: the colour reader's own lookup answer, through the page's real control.
  await browser.click(`[data-reader-task=${LOOKUP}]`);
  const rows = await evaluate(`(async()=>{const s=document.querySelector('[data-reader-query-field]');
    const o=[...s.options].find(o=>o.textContent.trim()==='适配方式');
    if(!o)throw Error('the page offers no way to state the adaptation method');
    s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));
    await new Promise(r=>setTimeout(r,0));
    const v=document.querySelector('[name=reader-query-value]');v.value=${JSON.stringify(METHOD_LABEL[colourMethod.method])};v.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,0));
    return {rows:[...document.querySelectorAll('[data-record]')].map(r=>({id:r.dataset.record,text:r.innerText.replace(/\\s+/g,' ').trim()})),verify:autoFEReader.verify()};})()`);
  observed = {choice, rows, modelText: await fs.readFile(path.join(directory, 'model.json'), 'utf8')};
} catch (error) {
  unreachable = String(error?.message ?? error).split(';')[0].slice(0, 240);
} finally {
  try { await browser?.close(); await host?.close(); if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200}); }
  catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

// ---------------------------------------------------------------- judgement
const failures = [];
if (unreachable) failures.push('the page could not present the decision at all: ' + unreachable);
let rule1 = null, rule2 = null, rule3 = null, rule4 = null;
if (!unreachable) {
  const statements = observed.choice.statements;
  const methodStatements = statements.filter(s => /反色|替换/.test(s.text) && !/本文|这篇指南|工具范围/.test(s.text));
  const joined = methodStatements.map(s => s.text).join(' ');
  const colourLabel = METHOD_LABEL[colourMethod.method];

  // Rule 1 -- reachability: the colour reader must be able to reach the method AND the literal line.
  // Reachability only: the page must connect a COLOUR photo to the method. Whether it does so with the
  // source's word (适合) rather than a flat rule sentence is rule 2's business -- keeping the wording
  // test here would make the two red arms fail for the same reason.
  const saysColour = new RegExp(`彩[^。]{0,20}${colourLabel}|${colourLabel}[^。]{0,20}彩`).test(joined);
  const literalOnChoice = observed.choice.text.includes(replacementExample.example);
  const literalOnRows = observed.rows.rows.some(r => r.text.includes(replacementExample.example));
  const colourRowsVisible = observed.rows.rows.some(r => /替换/.test(r.text)) && observed.rows.rows.length > 0;
  rule1 = {ok: saysColour && colourRowsVisible && (literalOnChoice || literalOnRows), saysColour, literalOnChoice, literalOnRows, colourRowsVisible};
  if (!rule1.ok) {
    const why = [];
    if (!colourRowsVisible) why.push(`the 适配方式 = ${colourLabel} answer returned no row, so the reader cannot see which method applies`);
    if (!saysColour) why.push(`nothing on the page says the colour photo is suited to ${colourLabel} (the source hedges it as 一般适合${colourMethod.subject}图片)`);
    if (!literalOnChoice && !literalOnRows) why.push(`the line the reader has to write (${replacementExample.example}) is not visible anywhere he can reach`);
    failures.push('rule 1 (reachability): ' + why.join('; '));
  }

  // Rule 2 -- fidelity: the page may say 适合 (the source's word), may not upgrade it to 推荐 for
  // choosing a method (source prose never does: 0 such occurrences), and may not attribute 特别 to
  // 原文 (the source prose never says 特别适合: 0 occurrences; only the 反色 image does).
  const upgrades = methodStatements.filter(s => /推荐/.test(s.text));
  // Rule B is about WHO is named as the speaker of 特别, not about substring co-occurrence. 特别 may
  // appear as a quotation of the image that carries it; it is misattribution when the article is named
  // as its speaker, or when it is asserted outside quotes. The frozen prose says 特别适合 nowhere and
  // 一般适合 twice (counted above).
  const specialClauses = methodStatements.flatMap(s => s.text.split(/[。；;\n]/).filter(c => /特别(适合|推荐)/.test(c)).map(c => ({id: s.id, clause: c.trim()})));
  const inventedSpecial = specialClauses.filter(({clause}) => {
    const quoted = /(「[^」]*特别[^」]*」|“[^”]*特别[^”]*”)/.test(clause);
    if (!quoted) return true;                                  // asserted in the page's own voice
    return /(原文|文章|题注)[^「」“”]{0,12}(特别)/.test(clause);   // 特别 attributed to the article's words
  }).map(x => ({id: x.id, text: x.clause}));
  const keepsHedge = methodStatements.some(s => /适合|适用/.test(s.text));
  rule2 = {ok: upgrades.length === 0 && inventedSpecial.length === 0 && keepsHedge,
    keepsHedge, upgrades: upgrades.map(s => s.text.slice(0, 80)), inventedSpecial: inventedSpecial.map(s => s.text.slice(0, 90)),
    sourceProseRecommendsChoosingAMethod: proseRecommendsChoosingAMethod, sourceProseSaysSpeciallySuits: proseSaysSpeciallySuits};
  if (upgrades.length) failures.push(`rule 2 (word): the page says 推荐 about choosing a method, which the source's prose never does (source occurrences of 推荐 for choosing a method: ${proseRecommendsChoosingAMethod}): ${upgrades.map(s => JSON.stringify(s.text.slice(0, 90))).join(' | ')}`);
  if (inventedSpecial.length) failures.push(`rule 2 (attribution): the page puts 特别 on the source's own words, but the prose never says 特别适合 (source occurrences: ${proseSaysSpeciallySuits}); that wording is inside the 反色 image only: ${inventedSpecial.map(s => JSON.stringify(s.text.slice(0, 90))).join(' | ')}`);
  if (!keepsHedge) failures.push(`rule 2 (basis): the page states which method suits a colour image but not that the source's basis is suitability (适合/适用) -- a rule sentence answers without the source's meaning`);

  // Rule 3 -- the high-DPI parameter must stay optional.
  const optionalRow = observed.rows.rows.find(r => new RegExp(`(^|\\s)${optionalExample.name}(\\s|=|，)`).test(r.text));
  const optionalStillOptional = optionalRow ? /可选/.test(optionalRow.text) : null;
  rule3 = {ok: optionalStillOptional !== false, parameter: optionalExample.name, visible: Boolean(optionalRow), saysOptional: optionalStillOptional};
  if (optionalStillOptional === false) failures.push(`rule 3 (optionality): ${optionalExample.name} is shown without its 可选 qualifier ("${optionalExample.usage}"), so an ordinary-resolution reader would think he must write it too`);

  // Rule 4 (#1544) -- reading order: the statement carrying this reader's own answer must not be
  // pushed behind statements that only bound the focus. Roles are derived from the MODEL's relations
  // (not from the page): a statement is a pure boundary when it qualifies the task subject and explains
  // none of it. Which statements those are is computed, so this rule names no id and no position.
  // This is a business statement about what the reader meets first, not a pixel budget: it holds at any
  // width, and the pixel readings are reported separately as phenomena.
  const roles = (() => {
    const model = JSON.parse(observed.modelText);
    const subject = model.tasks.find(t => t.id === TASK)?.subject;
    const relation = (type, from, to) => model.relations.some(r => r.type === type && r.from === from && r.to === to);
    const explainsSubject = id => relation('explains', id, subject);
    const boundsSubject = id => relation('qualifies', id, subject) && !explainsSubject(id);
    const bounds = model.statements.filter(s => boundsSubject(s.id)).map(s => s.id);
    const order = [...observed.choice.order].sort((a, b) => a.top - b.top).map(x => x.id);
    const answer = observed.choice.statements.find(s => new RegExp(`彩[^。]{0,20}${colourLabel}|${colourLabel}[^。]{0,20}彩`).test(s.text))?.id ?? null;
    return {subject, bounds, order, answer};
  })();
  const answerIndex = roles.answer === null ? -1 : roles.order.indexOf(roles.answer);
  const boundsAfter = roles.bounds.every(id => { const i = roles.order.indexOf(id); return i === -1 ? true : answerIndex !== -1 && answerIndex < i; });
  rule4 = {ok: answerIndex !== -1 && boundsAfter, subject: roles.subject, renderedOrder: roles.order,
    answerStatement: roles.answer, answerPosition: answerIndex, boundariesBehindAnswer: boundsAfter, pureBoundaries: roles.bounds};
  if (answerIndex === -1) failures.push('rule 4 (reading order): the statement that carries this reader\'s answer is not on the choice scene at all');
  else if (!boundsAfter) failures.push(`rule 4 (reading order): the scope note ${JSON.stringify(roles.bounds)} is read BEFORE the statement that answers this reader (${roles.answer}), so on a narrow screen a reader meets the boundary of the choice before the choice -- rendered order: ${roles.order.join(' -> ')}`);

  // A page that cannot verify itself is not evidence either way.
  if (observed.choice.verify?.ok !== true) failures.push('the page failed its own verification on the choice scene: ' + JSON.stringify(observed.choice.verify?.errors));
  if (observed.rows.verify?.ok !== true) failures.push('the page failed its own verification on the lookup answer: ' + JSON.stringify(observed.rows.verify?.errors));
}

const report = {
  ok: failures.length === 0,
  task: 'choose-method-for-a-colour-photo',
  mode: RED_ARM ? 'red-arm (' + RED_ARM + ')' : ARG_PAGE ? 'other page' : 'delivered page',
  page: ARG_PAGE ? path.basename(ARG_PAGE) : 'prototype.html',
  source: {colourMethod: METHOD_LABEL[colourMethod.method], colourHedge: colourMethod.caption, proseRecommends, proseRecommendsChoosingAMethod, proseSaysSpeciallySuits, proseSaysGenerallySuits},
  rules: {rule1, rule2, rule3, rule4},
  // Phenomena, not verdicts: how deep the answer sits in the current viewport. Reported so that "still
  // more than one screen" cannot be quietly written up as "the reader now finds it at once".
  distance: unreachable ? null : observed.choice.pixels,
  visible: unreachable ? null : {
    statements: observed.choice.statements.map(s => ({id: s.id, text: s.text.slice(0, 140)})),
    lookupRows: observed.rows.rows.map(r => r.id)
  },
  failures
};
await fs.writeFile(path.join(os.tmpdir(), 'accept-adaptation-choice.last.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
if (failures.length) process.exitCode = 1;
