// Business-task acceptance for stripe-com-pricing, task `narrow-fees-to-one-product`, judged
// independently of the implementation it judges.
//
//   node benchmarks/cases/stripe-com-pricing/accept-fee-narrow.mjs
//   node ... --page <prototype.html>   # judge another built page through the same control
//   node ... --red-arm                 # re-bake a still-legal page with one Billing fee row moved to
//                                      # another product, then judge THAT page (must exit 1)
//
// Declared intent (declared-tasks.json), verbatim:
//   purpose: "narrow the fee table to one product"
//   expects: "query field 产品 = 'Billing' -> exactly 2 rows, all rendered as the Billing reference"
//
// The verdict answers the EXPECTS sentence: the query the declaration names, its answer, and the
// reference each returned row renders. The expected set is re-derived from the FROZEN SOURCE
// (source-oracle.json) by grouping its products and features -- no row count, no record id and no
// product name is written into this file, and the implementation's matcher, model builder and plan
// are never imported.
//
// Exit 0 = the declared sentence holds. Exit 1 = it does not (problems name the row and the field).
// Exit 2 = the declared sentence holds, but the PURPOSE over every source product name does not: a
// substring search on the referenced label cannot narrow to a product whose name is contained in
// another product's name. Whether a name search on a product field must narrow or merely look up is
// a product decision the declaration does not make, so this file reports it and exits 2 instead of
// calling the task done or not done -- see accept-fee-narrow.criteria.md §六.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const FIELD = '产品';
const TERM = 'Billing';
const ARG_PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : null;
const RED_ARM = process.argv.includes('--red-arm');
const keyOf = (product, label) => product + '/' + label;

// The source side: which product each fee row belongs to. A grouping of published structure, not a
// re-implementation of the reader's matching.
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const own = new Map(); // product label -> Set of source row keys
const ownerOf = new Map(); // source row key -> product label
for (const product of oracle.products) {
  const keys = new Set();
  for (const feature of product.features) {
    const key = keyOf(product.label, feature.label);
    if (ownerOf.has(key)) throw new Error('ambiguous source row key, cannot judge by label: ' + key);
    ownerOf.set(key, product.label);
    keys.add(key);
  }
  own.set(product.label, keys);
}
if (!own.has(TERM)) throw new Error('the frozen source no longer lists a product named ' + TERM + ', so the declared example cannot be judged');

let page = ARG_PAGE ? await fs.readFile(path.resolve(ARG_PAGE)) : await fs.readFile(path.join(directory, 'prototype.html'));
if (RED_ARM) {
  // Red arm: move one Billing fee row to another product and re-bake. buildReaderDocument validates
  // the model, so a failure below is the answer being wrong, not the page being broken.
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const fees = model.collections.find(c => c.id === 'product-fees');
  const products = model.collections.find(c => c.id === 'priced-products').records;
  const victim = fees.records.find(r => r.values.product === products.find(r => r.label === TERM).id);
  if (!victim) throw new Error('red arm: the source model has no ' + TERM + ' fee row to reattribute');
  victim.values.product = products.find(r => r.label !== TERM).id;
  page = Buffer.from(buildReaderDocument(model, {policy: 'reading', appearance: {scheme: 'light'}}), 'utf8');
}

let browser, host, temporary;
const readings = new Map();
let fieldLabel = null;
let failure = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-narrow-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  await browser.click('[data-reader-task=find-product-fees]');
  fieldLabel = await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()===' + JSON.stringify(FIELD) + ');if(!o)throw Error("no query field named ' + FIELD + '");s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.textContent.trim()})()');
  for (const product of oracle.products) {
    await browser.fill('[name=reader-query-value]', product.label);
    readings.set(product.label, await evaluate('({query:autoFEReader.plan.query,status:(document.querySelector("[data-reader-query-status]")??{}).textContent??null,rows:[...document.querySelectorAll("[data-record]")].map(r=>({product:(r.querySelector("[data-property=product] [data-reference-label]")??{}).textContent?.trim()??null,label:(r.querySelector("[data-record-label]")??{}).textContent?.trim()??null,reasons:[...r.querySelectorAll("[data-match-reason]")].map(e=>({property:e.dataset.matchProperty,value:e.dataset.matchValue,text:e.textContent.trim()}))}))})'));
  }
} catch (error) {
  failure = String(error?.message ?? error).split('\n')[0].slice(0, 240);
} finally {
  try {
    await browser?.close();
    await host?.close();
    if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200});
  } catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

// What the row itself says about why it came back. Used only to make a reported defect legible:
// the same sentence is what a reader sees, so a foreign row can be checked on the page.
const reasonOf = row => (row.reasons ?? []).map(reason => `; the row says ${reason.property} contains “${reason.value}”`).join('');

// One product name, judged: does the answer hold exactly that product's source rows, each rendered
// as that product's reference?
function judge(label) {
  const reading = readings.get(label), expected = own.get(label);
  if (!reading) return {label, ok: false, reasons: ['no answer was read for product ' + label]};
  const reasons = [];
  if (JSON.stringify(reading.query) !== JSON.stringify({product: label})) reasons.push(`the control did not apply the intended condition on ${FIELD} (query=${JSON.stringify(reading.query)})`);
  const returned = new Set(), foreign = [];
  for (const row of reading.rows) {
    const key = keyOf(row.product, row.label);
    returned.add(key);
    // Two distinct failures: the row belongs to another product, or it renders a reference other
    // than the product that was asked for.
    if (!expected.has(key)) foreign.push(ownerOf.has(key) ? `${key} (belongs to ${ownerOf.get(key)}${reasonOf(row)})` : `${key} (not in the frozen source)`);
    else if (row.product !== label) foreign.push(`${key} (rendered as ${row.product})`);
  }
  // A row returned under the wrong reference is already named as foreign; do not call its own key
  // missing as well, that would report one defect twice.
  const missing = [...expected].filter(k => !returned.has(k) && !foreign.some(f => f.startsWith(k + ' ')));
  if (foreign.length) reasons.push(`${FIELD} = ${label}: ${foreign.length} returned row(s) do not belong to ${label}: ${foreign.join(', ')}`);
  if (missing.length) reasons.push(`${FIELD} = ${label}: ${missing.length} source row(s) of ${label} are missing: ${missing.join(', ')}`);
  return {label, ok: reasons.length === 0, expected: expected.size, returned: reading.rows.length, status: reading.status, reasons};
}

const verdicts = fieldLabel ? [...own.keys()].map(judge) : [];
const declaredVerdict = verdicts.find(v => v.label === TERM);
const problems = [];
if (failure) problems.push('the page could not answer the task at all: ' + failure);
if (fieldLabel && !declaredVerdict.ok) problems.push(...declaredVerdict.reasons);

// The purpose over every product name. Not the verdict (the declaration names one query), but not
// hidden either: a green gate over a failing generalization is the exact defect this unit keeps
// finding, so the reading is printed and the exit code distinguishes it.
const generalization = verdicts.filter(v => !v.ok);
const verdictOk = problems.length === 0;
const exitCode = !verdictOk ? 1 : generalization.length ? 2 : 0;
console.log(JSON.stringify({
  ok: verdictOk, task: 'narrow-fees-to-one-product',
  mode: RED_ARM ? 'red-arm (one ' + TERM + ' fee row moved to another product)' : 'delivered page',
  page: ARG_PAGE ? path.basename(ARG_PAGE) : 'prototype.html', field: fieldLabel, term: TERM,
  expectedRows: declaredVerdict?.expected ?? null, returnedRows: declaredVerdict?.returned ?? null,
  status: declaredVerdict?.status ?? null,
  problems,
  productNameSearch: {
    judged: verdicts.length, failingProducts: generalization.length,
    // Named so a reader can check them without re-running this file.
    failures: generalization.map(v => ({product: v.label, expected: v.expected, returned: v.returned, reasons: v.reasons, rows: readings.get(v.label)?.rows.map(r => ({product: r.product, label: r.label, says: (r.reasons ?? []).map(x => x.value)})) ?? null})),
    // Read the note off the reading, not off the exit code: in the red arm the verdict fails too,
    // so keying on exitCode printed "no product name pulled in another row" while a row had in fact
    // been pulled in. This note only answers the question this list answers.
    note: !generalization.length
      ? "No product name pulled in another product's rows."
      : exitCode === 2
        ? 'The declared sentence holds. These product names do not narrow to one product because the field is a substring search on the referenced label. Whether a name search on a product field must narrow or merely look up is a product decision the declaration does not make (accept-fee-narrow.criteria.md §六); this file reports it and exits 2 rather than calling the task done or not done.'
        : 'These product names do not narrow to one product, on top of the verdict failure named above; the same substring question applies.',
  },
}, null, 1));
if (exitCode) process.exitCode = exitCode;
