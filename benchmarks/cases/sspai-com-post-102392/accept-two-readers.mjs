// Business acceptance for sspai-com-post-102392: two readers, one page, DIFFERENT correct answers.
//
//   node benchmarks/cases/sspai-com-post-102392/accept-two-readers.mjs
//   node ... --red-arm-flatten    # both methods' suitability value flattened to 图   -> must exit 1 (rule 1)
//   node ... --red-arm-merge      # both methods share ONE basis sentence            -> must exit 1 (rule 2: same basis)
//   node ... --red-arm-template   # basis replaced by a rule/template sentence       -> must exit 1 (rule 2: not source wording)
//
// Criteria: accept-two-readers.criteria.md, frozen before this file existed.
// The two requests are the ones a reader actually arrives with:
//   R1 "my picture is COLOUR"    -> 替换, basis 一般适合彩色图片
//   R2 "my picture is GREY-WHITE"-> 反色, basis 一般适合黑/灰白图片 PLUS the syntax figure's own
//                                   特別適合 sentence, spoken by the FIGURE (not by the article)
// Every expectation is re-derived from artifacts.json (the article's own captions) and
// transcriptions.json (the human read of the source images). Nothing under semantic/ is imported;
// model.json is only ever re-baked for a red arm, never read for an expectation.
//
// Exit 0 = the two requests are answered differently and each answer carries its own source sentence.
// Exit 1 = they are not separated (the page rewrote the article instead of answering the reader).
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
const TASK = 'find-method-for-image';
const ARM = process.argv.includes('--red-arm-flatten') ? 'flatten'
  : process.argv.includes('--red-arm-merge') ? 'merge'
  : process.argv.includes('--red-arm-template') ? 'template' : null;

// ---------------------------------------------------------------- source side (no implementation)
const artifacts = JSON.parse(await fs.readFile(path.join(directory, 'artifacts.json'), 'utf8'));
const transcriptions = JSON.parse(await fs.readFile(path.join(directory, 'transcriptions.json'), 'utf8'));

// Which method suits which kind of image, read out of the article's OWN result captions:
//   「在 Dark Mode 时显示指定的图片（一般适合彩色图片）」 -> 替换 / 彩色
//   「在 Dark Mode 时「反色」显示的效果（一般适合黑/灰白图片）」 -> 反色 / 黑/灰白
const suited = artifacts.filter(a => a.purpose === 'result').map(asset => {
  const kind = /（一般适合(.+?)图片）/.exec(asset.caption ?? '')?.[1] ?? null;
  const method = asset.method.includes('反色') ? '反色' : asset.method.includes('替换') ? '替换' : null;
  return {asset: asset.id, method, kind, basis: kind ? `一般适合${kind}图片` : null, caption: asset.caption};
}).filter(x => x.method && x.kind);
const colour = suited.find(x => /彩/.test(x.kind));
const grey = suited.find(x => /灰|黑白/.test(x.kind));
if (!colour || !grey) throw Error('the frozen captions no longer state which method suits a colour image and which suits a grey/black-white image, so the two requests cannot be judged');
if (colour.method === grey.method) throw Error('the frozen captions now point both image kinds at one method, so there is no second answer to judge');

// The sentence that belongs to the 反色 syntax FIGURE, from the human transcription of that image.
const figureParameter = transcriptions.parameters.find(p => p.method === 'inversion' && /特别适合/.test(p.usage ?? ''));
if (!figureParameter) throw Error('the transcription no longer records the 反色 figure saying 特别适合, so attribution cannot be judged');
const figureClause = /([^。；]*特别适合[^。；]*)/.exec(figureParameter.usage)[1].trim();
const figureSentence = figureClause.replace(/^原图/, '').trim();

// ---------------------------------------------------------------- page side
let page = await fs.readFile(path.join(directory, 'prototype.html'));
if (ARM) {
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const collection = model.collections.find(c => c.records?.some(r => r.values?.imageKind !== undefined));
  if (!collection) throw Error('red arm: the model has no collection carrying a suitability value, so the arm would be empty');
  const rows = collection.records;
  if (ARM === 'flatten') {
    // The distinguishing information is removed: both methods are described as suited to "图".
    // The row structure, the control, the sources and verify() are untouched.
    for (const record of rows) if ('imageKind' in record.values) record.values.imageKind = '图';
  } else if (ARM === 'merge') {
    // Both methods keep their own image kind, so the row sets still differ -- but they now share ONE
    // basis sentence, which is what "只换了措辞" looks like when the rows happen to differ.
    for (const record of rows) if ('sourceBasis' in record.values) record.values.sourceBasis = '适合不同图像';
  } else {
    // A rule/template page: the answer is right, the sentence is what a lookup table would emit.
    for (const record of rows) if ('sourceBasis' in record.values) record.values.sourceBasis = `${record.values.imageKind}图片用${record.values.name}方式。`;
  }
  page = Buffer.from(buildReaderDocument(model, {appearance: {scheme: 'light'}, artifactsDirectory: path.join(benchmark, 'artifacts')}), 'utf8');
}

const askWith = async (browser, value) => browser.evaluate(`(async()=>{
  const field=document.querySelector('[data-reader-query-field]');
  const option=[...field.options].find(o=>/适用图像/.test(o.textContent.trim()));
  if(!option)throw Error('the page never lets the reader say which kind of image he has');
  field.value=option.value;field.dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,0));
  const input=document.querySelector('[name=reader-query-value]');
  input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,50));
  return {asked:${JSON.stringify(value)},query:autoFEReader.plan.query,
    ids:(autoFEReader.plan.records??[]).map(r=>r.id),
    rows:[...document.querySelectorAll('[data-record]')].map(r=>r.innerText.replace(/\\s+/g,' ').trim()),
    basisCells:[...document.querySelectorAll('[data-record]')].map(r=>(r.querySelector('[data-property=sourceBasis]')??{}).textContent?.trim()??null),
    reasons:[...document.querySelectorAll('[data-match-reason]')].map(e=>e.textContent.trim()),
    status:(document.querySelector('[data-reader-query-status]')??{}).textContent?.trim()??null,
    verify:autoFEReader.verify().ok};})()`);

let browser, host, temporary, observed = null, unreachable = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-sspai-tworeaders-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, wait} = browser;
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  await browser.click(`[data-reader-task=${TASK}]`);
  const before = await browser.evaluate(`(()=>{const plan=autoFEReader.plan;return {task:plan.task?.id??null,kind:plan.kind??null,
    records:(plan.records??[]).map(r=>({id:r.id,label:r.label??null})),
    fields:[...document.querySelectorAll('[data-reader-query-field] option')].map(o=>o.textContent.trim()),
    verify:autoFEReader.verify().ok};})()`);
  const colourAnswer = await askWith(browser, colour.kind);
  const greyAnswer = await askWith(browser, grey.kind);
  observed = {before, colour: colourAnswer, grey: greyAnswer};
} catch (error) {
  unreachable = String(error?.message ?? error).split(';')[0].slice(0, 240);
} finally {
  try { await browser?.close(); await host?.close(); if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200}); }
  catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

// ---------------------------------------------------------------- judgement
const failures = [];
if (unreachable) failures.push('the page could not even be asked which kind of image the reader has: ' + unreachable);
let rule1 = null, rule2 = null, rule3 = null;
if (!unreachable) {
  const c = observed.colour, g = observed.grey;
  const cText = c.rows.join(' ⏎ '), gText = g.rows.join(' ⏎ ');

  // Rule 1 -- the two requests must land on DIFFERENT records, each the right one for the image kind.
  // Only the method names are compared here; wording is rule 2's business, so the arms cannot all fail
  // for the same reason.
  const cRight = c.rows.length === 1 && cText.includes(colour.method) && !cText.includes(grey.method);
  const gRight = g.rows.length === 1 && gText.includes(grey.method) && !gText.includes(colour.method);
  const differs = JSON.stringify(c.ids) !== JSON.stringify(g.ids);
  rule1 = {ok: cRight && gRight && differs, colourRows: c.ids, greyRows: g.ids, colourSays: colour.method, greySays: grey.method, differs,
    asked: {colour: colour.kind, grey: grey.kind}};
  if (!rule1.ok) failures.push(`rule 1 (separation): the two requests were not answered separately -- asked ${JSON.stringify(colour.kind)} returned ${JSON.stringify(c.ids)} (${c.rows.length} row(s)), asked ${JSON.stringify(grey.kind)} returned ${JSON.stringify(g.ids)} (${g.rows.length} row(s)); each answer must be exactly one method, the one the frozen caption calls 一般适合${colour.kind}/${grey.kind}图片`);

  // Rule 2 -- each answer must carry ITS OWN source sentence, verbatim, and the two sentences must differ.
  // Read the row's own 题注原句 cell: substring-testing the whole row would let one shared template
  // sentence pass for both answers, and would never name the "same grounds" failure on its own.
  const cCell = c.basisCells.length === 1 ? c.basisCells[0] : null;
  const gCell = g.basisCells.length === 1 ? g.basisCells[0] : null;
  const sameBasis = cCell !== null && gCell !== null && cCell === gCell;
  const cBasis = cCell === colour.basis && !cText.includes(grey.basis);
  const gBasis = gCell === grey.basis && !gText.includes(colour.basis);
  const figureCarried = gText.includes(figureSentence);
  rule2 = {ok: cBasis && gBasis && figureCarried && !sameBasis,
    colourCarriesItsBasis: cBasis, greyCarriesItsBasis: gBasis, greyCarriesTheFigureSentence: figureCarried, sameBasis,
    renderedBasis: {colour: cCell, grey: gCell}, expected: {colour: colour.basis, grey: grey.basis, figure: figureSentence}};
  // The "只换了措辞" failure is named by itself: the two answers carry the SAME sentence. Without this
  // separate line, the merge arm and the template arm would fail identically and neither would say which
  // defect it found.
  if (sameBasis) failures.push(`rule 2 (basis): both requests are answered with THE SAME basis sentence ${JSON.stringify(cCell)} -- the rows differ but the page did not distinguish these two readers' grounds, which is 「只换了措辞」`);
  if (!sameBasis && cCell !== null && cCell !== colour.basis) failures.push(`rule 2 (basis): the ${colour.kind} answer's basis is ${JSON.stringify(cCell)}, not the source's own sentence ${JSON.stringify(colour.basis)} (a rule sentence answers without the source's meaning)`);
  if (!sameBasis && gCell !== null && gCell !== grey.basis) failures.push(`rule 2 (basis): the ${grey.kind} answer's basis is ${JSON.stringify(gCell)}, not the source's own sentence ${JSON.stringify(grey.basis)} (a rule sentence answers without the source's meaning)`);
  if (cCell === null) failures.push(`rule 2 (basis): the ${colour.kind} answer shows no basis sentence at all`);
  if (gCell === null) failures.push(`rule 2 (basis): the ${grey.kind} answer shows no basis sentence at all`);
  if (!figureCarried) failures.push(`rule 2 (basis): the ${grey.method} answer dropped the syntax figure's own sentence ${JSON.stringify(figureSentence)}, which is part of why the source points a black/grey/white picture at ${grey.method}`);

  // Rule 3 -- the speakers must not be mixed: 特别 belongs to the FIGURE, and the colour answer, whose
  // caption says only 一般, must not carry 特别 at all.
  const greySpecialClauses = gText.split(/[。；;\n⏎]/).filter(x => /特别(适合|推荐)/.test(x)).map(x => x.trim());
  const misattributed = greySpecialClauses.filter(clause => /(原文|文章|题注)[^「」“”]{0,12}特别/.test(clause));
  const colourClaimsSpecial = /特别/.test(cText);
  const figureNamed = greySpecialClauses.some(clause => /(语法示例图|示例图|原图|图中)/.test(clause));
  rule3 = {ok: misattributed.length === 0 && !colourClaimsSpecial && figureNamed,
    greySpecialClauses, misattributed, colourClaimsSpecial, figureNamed};
  if (misattributed.length) failures.push(`rule 3 (attribution): the page puts 特别 on the article's own words (${JSON.stringify(misattributed)}), but the prose says 一般适合 and only the 反色 syntax figure says 特别适合`);
  if (colourClaimsSpecial) failures.push(`rule 3 (attribution): the ${colour.kind} answer carries 特别, but the source states 特别适合 only about black/white/grey pictures`);
  if (!figureNamed) failures.push('rule 3 (attribution): the 特别適合 sentence is not attributed to the figure that says it (no 语法示例图/原图/图中 in that clause)');

  // A page that cannot verify itself is not evidence either way.
  for (const [name, answer] of [['colour', observed.colour], ['grey', observed.grey]])
    if (answer.verify !== true) failures.push(`the page failed its own verification while answering the ${name} request`);
  if (observed.before.verify !== true) failures.push('the page failed its own verification before any request was made');
}

// A rule can fail without pushing a failure line if the two disagree; the summary must never print a
// verdict beside a rule that says otherwise (this file did exactly that once: rule2.ok was false while
// the report said ok:true, because one branch read the other answer's text).
const report = {
  ok: failures.length === 0 && [rule1, rule2, rule3].every(rule => rule === null || rule.ok === true),
  task: 'answer-two-readers-with-different-images',
  mode: ARM ? 'red-arm (' + ARM + ')' : 'delivered page',
  page: {bytes: page.length, sha256_16: hash(page).slice(0, 16)},
  source: {colour: colour.basis, grey: grey.basis, figure: figureSentence, captions: {colour: colour.caption, grey: grey.caption}},
  rules: {rule1, rule2, rule3},
  answers: unreachable ? null : {
    colour: {asked: observed.colour.asked, status: observed.colour.status, rows: observed.colour.rows, reasons: observed.colour.reasons},
    grey: {asked: observed.grey.asked, status: observed.grey.status, rows: observed.grey.rows, reasons: observed.grey.reasons}
  },
  failures
};
await fs.writeFile(path.join(os.tmpdir(), 'accept-two-readers.last.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
if (!report.ok) process.exitCode = 1;
