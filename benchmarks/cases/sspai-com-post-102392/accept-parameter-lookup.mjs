// Business-task acceptance for sspai-com-post-102392, judged independently of the implementation
// it judges.
//
//   node benchmarks/cases/sspai-com-post-102392/accept-parameter-lookup.mjs
//   node ... --page <prototype.html>   # judge another built page through the same control
//   node ... --red-arm                 # re-bake a still-legal page with one non-替换 parameter
//                                      # re-attributed to 替换, then judge THAT page (must exit 1)
//   node ... --red-arm-name            # re-bake a still-legal page with another parameter renamed to
//                                      # darksrc, then judge THAT page (must exit 1)
//
// Declared intent (declared-tasks.json), verbatim:
//   find-parameter-by-adaptation-method: "query field 适配方式 = '替换' -> exactly the parameters
//     whose method is replacement, every returned row rendered as the 替换 reference, and each
//     row's 原图示例 equal to that parameter's transcribed example"
//   find-parameter-by-name: "query field 参数 = 'darksrc' -> exactly the parameters named darksrc,
//     and never the parameter named darksrcset"
//
// The expected sets come from the two frozen files a third party can read: transcriptions.json
// (a human read each source image) and artifacts.json (content identity of those images). No row
// count, no record id and no example string is written into this file, and the implementation's
// matcher, model builder and plan are never imported.
//
// Exit 0 = both declared sentences hold. Exit 1 = they do not (problems name the row and field).
// Exit 2 = they hold, but the PURPOSE over every parameter name does not: another parameter name is
// a prefix of, or contained in, a different parameter's name. That is reported rather than decided
// because the declaration only names `darksrc`. See accept-parameter-lookup.criteria.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const METHOD_FIELD = '适配方式';
const METHOD_TERM = '替换';
const NAME_FIELD = '参数';
const NAME_TERM = 'darksrc';
const TASK = 'find-image-parameter';
const ARG_PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : null;
const RED_ARM = process.argv.includes('--red-arm-name') ? 'name' : process.argv.includes('--red-arm') ? 'method' : null;

// The source side. transcriptions.json is the human transcription of the four inspected source
// images; artifacts.json carries each image's content identity. Both are committed with the case.
const transcriptions = JSON.parse(await fs.readFile(path.join(directory, 'transcriptions.json'), 'utf8'));
const artifacts = JSON.parse(await fs.readFile(path.join(directory, 'artifacts.json'), 'utf8'));
const parameters = transcriptions.parameters;
if (!Array.isArray(parameters) || !parameters.length) throw new Error('transcriptions.json carries no parameters, so the declaration cannot be judged');
for (const parameter of parameters) {
  const asset = artifacts.find(a => a.id === parameter.sourceAsset);
  // Criteria §2 rule 3: an expectation is only usable if the transcription it rests on can be
  // traced to an image a human actually looked at. Otherwise the reading would be judging the
  // transcriber's guess, not the page.
  if (!asset) throw new Error(`transcription ${parameter.id} cites ${parameter.sourceAsset}, which artifacts.json does not list`);
  if (asset.visualInspection !== 'inspected') throw new Error(`transcription ${parameter.id} rests on ${asset.id}, which is not marked visually inspected`);
  if (asset.uri !== parameter.sourceURI) throw new Error(`transcription ${parameter.id} and artifact ${asset.id} disagree on the image identity`);
}
const methodLabel = method => method === 'inversion' ? '反色' : method === 'replacement' ? '替换' : null;
for (const parameter of parameters) if (!methodLabel(parameter.method)) throw new Error(`transcription ${parameter.id} has an unknown method ${parameter.method}`);
const expectedByMethod = new Map(); // rendered method label -> Set of parameter ids
const expectedByName = new Map(); // parameter name -> Set of parameter ids
for (const parameter of parameters) {
  const label = methodLabel(parameter.method);
  if (!expectedByMethod.has(label)) expectedByMethod.set(label, new Set());
  expectedByMethod.get(label).add(parameter.id);
  if (!expectedByName.has(parameter.name)) expectedByName.set(parameter.name, new Set());
  expectedByName.get(parameter.name).add(parameter.id);
}
const byId = new Map(parameters.map(p => [p.id, p]));
if (!expectedByMethod.has(METHOD_TERM)) throw new Error(`the frozen transcriptions no longer contain a parameter from method ${METHOD_TERM}, so the declared example cannot be judged`);
if (!expectedByName.has(NAME_TERM)) throw new Error(`the frozen transcriptions no longer contain a parameter named ${NAME_TERM}, so the declared example cannot be judged`);

let page = ARG_PAGE ? await fs.readFile(path.resolve(ARG_PAGE)) : await fs.readFile(path.join(directory, 'prototype.html'));
if (RED_ARM) {
  // Red arm: rename a parameter that is NOT the one asked about, so the model stays legal (names
  // are ordinary text values, not identities) and buildReaderDocument still validates. A failure
  // below is then the answer being wrong, not the page being broken.
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const collection = model.collections.find(c => c.id === 'image-parameters');
  const methods = model.collections.find(c => c.id === 'adaptation-methods').records;
  const replacement = methods.find(r => r.label === METHOD_TERM);
  if (RED_ARM === 'name') {
    // Second red arm: rename a different parameter to the term asked about. The row set then answers
    // a question nobody asked, and the page shows a name the transcription does not support.
    const other = collection.records.find(r => r.values.name !== NAME_TERM);
    if (!other) throw new Error('red arm: the model has no other parameter name to rename');
    other.values.name = NAME_TERM;
  } else {
    // Flip the method of one non-replacement parameter: a stale answer would keep saying 反色.
    const victim = collection.records.find(r => r.values.method !== replacement.id);
    if (!victim) throw new Error('red arm: the model has no non-' + METHOD_TERM + ' parameter to reattribute');
    victim.values.method = replacement.id;
  }
  page = Buffer.from(buildReaderDocument(model, {policy: 'reading', appearance: {scheme: 'light'}, artifactsDirectory: path.resolve(directory, '../../artifacts')}), 'utf8');
}

let browser, host, temporary;
let fieldLabels = null;
let methodReading = null;
let nameReading = null;
const nameReadings = new Map();
let failure = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-sspai-lookup-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  await browser.click('[data-reader-task=' + TASK + ']');
  // Pick a query field by its visible label and read back which label it really was.
  const setField = async wanted => evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()===' + JSON.stringify(wanted) + ');if(!o)throw Error("no query field named ' + wanted.replace(/"/g, '\\"') + '");s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.textContent.trim()})()');
  const readRows = async () => evaluate('({query:autoFEReader.plan.query,status:(document.querySelector("[data-reader-query-status]")??{}).textContent??null,rows:[...document.querySelectorAll("[data-record]")].map(r=>({id:r.dataset.record,name:(r.querySelector("[data-property=name]")??{}).textContent?.trim()??null,example:(r.querySelector("[data-property=example]")??{}).textContent?.trim()??null,method:(r.querySelector("[data-property=method] [data-reference-label]")??{}).textContent?.trim()??null}))})');
  fieldLabels = {};
  fieldLabels.method = await setField(METHOD_FIELD);
  await browser.fill('[name=reader-query-value]', METHOD_TERM);
  methodReading = await readRows();
  fieldLabels.name = await setField(NAME_FIELD);
  for (const name of [...expectedByName.keys()].sort()) {
    await browser.fill('[name=reader-query-value]', name);
    nameReadings.set(name, await readRows());
  }
  nameReading = nameReadings.get(NAME_TERM);
} catch (error) {
  failure = String(error?.message ?? error).split('\n')[0].slice(0, 240);
} finally {
  try {
    await browser?.close();
    await host?.close();
    if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200});
  } catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

// Task 1: does 适配方式 = 替换 answer exactly the replacement parameters, rendered as 替换, with
// the transcribed example in each row?
function judgeMethod() {
  const reasons = [], expected = expectedByMethod.get(METHOD_TERM), reading = methodReading;
  if (!reading) return {ok: false, reasons: ['no answer was read for ' + METHOD_FIELD + ' = ' + METHOD_TERM]};
  if (JSON.stringify(reading.query) !== JSON.stringify({method: reading.query?.method}) || Object.keys(reading.query ?? {}).length !== 1) reasons.push(`the control did not apply exactly one condition on ${METHOD_FIELD} (query=${JSON.stringify(reading.query)})`);
  const returned = new Set(), foreign = [];
  for (const row of reading.rows) {
    returned.add(row.id);
    const known = byId.get(row.id);
    if (!known) { foreign.push(`${row.id} (not in the frozen transcriptions)`); continue; }
    if (!expected.has(row.id)) { foreign.push(`${row.id}/${known.name} (its transcribed method is ${methodLabel(known.method)})`); continue; }
    if (row.method !== METHOD_TERM) foreign.push(`${row.id}/${known.name} (rendered as ${row.method})`);
    if (row.example !== known.example) reasons.push(`${row.id}/${known.name}: 原图示例 renders ${JSON.stringify(row.example)} but the transcription says ${JSON.stringify(known.example)}`);
  }
  const missing = [...expected].filter(id => !returned.has(id));
  if (foreign.length) reasons.push(`${METHOD_FIELD} = ${METHOD_TERM}: ${foreign.length} returned row(s) do not belong there: ${foreign.join(', ')}`);
  if (missing.length) reasons.push(`${METHOD_FIELD} = ${METHOD_TERM}: ${missing.length} source parameter(s) are missing: ${missing.map(id => id + '/' + byId.get(id).name).join(', ')}`);
  return {ok: reasons.length === 0, expected: expected.size, returned: reading.rows.length, status: reading.status, reasons};
}

// Task 2: does 参数 = darksrc answer exactly the darksrc parameters and never another name?
function judgeName(name) {
  const reasons = [], expected = expectedByName.get(name), reading = nameReadings.get(name);
  if (!reading) return {ok: false, reasons: ['no answer was read for ' + NAME_FIELD + ' = ' + name]};
  const returned = new Set(), foreign = [];
  for (const row of reading.rows) {
    returned.add(row.id);
    const known = byId.get(row.id);
    if (!expected.has(row.id)) foreign.push(known ? `${row.id}/${known.name} (named ${JSON.stringify(known.name)}, not ${JSON.stringify(name)})` : `${row.id} (not in the frozen transcriptions)`);
  }
  const missing = [...expected].filter(id => !returned.has(id));
  if (foreign.length) reasons.push(`${NAME_FIELD} = ${name}: ${foreign.length} returned row(s) answer a different question: ${foreign.join(', ')}`);
  if (missing.length) reasons.push(`${NAME_FIELD} = ${name}: ${missing.length} source parameter(s) are missing: ${missing.map(id => id + '/' + byId.get(id).name).join(', ')}`);
  // The declaration names what the row SHOWS, not only which rows come back: a row that renders a
  // different parameter name is a wrong answer even if the row set is right.
  for (const row of reading.rows) {
    const known = byId.get(row.id);
    if (known && row.name !== known.name) reasons.push(`${row.id}: renders ${NAME_FIELD} ${JSON.stringify(row.name)} but the transcription says ${JSON.stringify(known.name)}`);
  }
  return {ok: reasons.length === 0, expected: expected.size, returned: reading.rows.length, status: reading.status, reasons};
}

const methodVerdict = fieldLabels ? judgeMethod() : {ok: false, reasons: []};
const nameVerdict = fieldLabels ? judgeName(NAME_TERM) : {ok: false, reasons: []};
const problems = [];
if (failure) problems.push('the page could not answer the task at all: ' + failure);
if (!failure && !fieldLabels) problems.push('the delivered task ' + TASK + ' did not expose the query controls the declaration names');
if (fieldLabels && !methodVerdict.ok) problems.push(...methodVerdict.reasons);
if (fieldLabels && !nameVerdict.ok) problems.push(...nameVerdict.reasons);

// The purpose over every parameter name. Not the verdict (the declaration names one query), but a
// green gate over a failing generalization is the defect this unit keeps finding, so it is printed
// and the exit code distinguishes it from a failing declaration.
const nameFailures = fieldLabels ? [...expectedByName.keys()].sort().map(judgeName).filter(v => !v.ok) : [];
const verdictOk = problems.length === 0;
const exitCode = !verdictOk ? 1 : nameFailures.length ? 2 : 0;
console.log(JSON.stringify({
  ok: verdictOk,
  tasks: ['find-parameter-by-adaptation-method', 'find-parameter-by-name'],
  mode: RED_ARM === 'name' ? 'red-arm (one other parameter renamed to ' + NAME_TERM + ')' : RED_ARM ? 'red-arm (one non-' + METHOD_TERM + ' parameter re-attributed to ' + METHOD_TERM + ')' : 'delivered page',
  page: ARG_PAGE ? path.basename(ARG_PAGE) : 'prototype.html',
  fields: fieldLabels,
  methodQuery: {
    term: METHOD_TERM,
    expectedRows: methodVerdict.expected ?? null, returnedRows: methodVerdict.returned ?? null, status: methodVerdict.status ?? null,
    rows: methodReading ? methodReading.rows.map(r => ({id: r.id, name: r.name, method: r.method, example: r.example})) : null,
  },
  nameQuery: {
    term: NAME_TERM,
    expectedRows: nameVerdict.expected ?? null, returnedRows: nameVerdict.returned ?? null, status: nameVerdict.status ?? null,
    rows: nameReading ? nameReading.rows.map(r => ({id: r.id, name: r.name})) : null,
  },
  problems,
  parameterNameSearch: {
    judged: fieldLabels ? expectedByName.size : 0, failingNames: nameFailures.length,
    failures: nameFailures.map(v => ({term: v.reasons[0]?.slice(0, 160) ?? null, expected: v.expected, returned: v.returned, reasons: v.reasons})),
    note: !nameFailures.length
      ? 'No parameter name pulled in a parameter with a different name.'
      : 'These parameter names do not answer only their own parameters. A declared task that names one of them is a failure below; the rest are reported so a green verdict is not read as a clean field (accept-parameter-lookup.criteria.md §六).',
  },
}, null, 1));
if (exitCode) process.exitCode = exitCode;
