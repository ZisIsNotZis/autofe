// Business-task acceptance for stripe-com-pricing, task `find-fee-rows-by-pricing-term`, judged
// independently of the implementation it judges.
//
//   node benchmarks/cases/stripe-com-pricing/accept-fee-term-search.mjs
//   node ... --page <prototype.html>     # judge another built page through the same control
//
// Declared intent (declared-tasks.json): "query field 收费与适用条件 = 'ACH' -> at least one row,
// every returned row's pricing text mentions ACH".
//
// The expected set is re-derived from the FROZEN SOURCE (source-oracle.json) by testing each fee
// row's own text for ACH as a WORD. No row count, no record id and no product name is written into
// this file, and the implementation's matcher is never imported. The observed set comes from the
// DELIVERED page through the reader's own field + keyword control.
//
// Exit 0 = the two sets are equal in both directions. Exit 1 = they differ; the differing rows are
// printed together with the field that was queried.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const FIELD = '收费与适用条件';
const TERM = 'ACH';
const ARG_PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : null;

// A term occurs as a WORD when it is not glued to other letters or digits. That is the reader's
// question stated on the source side: "does this fee row say ACH", not "do these three letters occur
// somewhere in the row" -- `each` is a different word that happens to contain them.
const asWord = (text, term) => {
  const hay = String(text ?? '').toLocaleLowerCase('en');
  const needle = term.toLocaleLowerCase('en');
  const glued = c => c !== undefined && /[A-Za-z0-9_]/.test(c);
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    if (!glued(hay[at - 1]) && !glued(hay[at + needle.length])) return true;
  }
  return false;
};
const keyOf = (product, label) => product + '/' + label;

const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const expected = [];
for (const product of oracle.products) for (const feature of product.features) {
  // The row's own published text: what the page shows for it is the service scope plus the price
  // clause, so either may carry the term.
  const text = [feature.description, feature.priceText].filter(Boolean).join('\n');
  if (asWord(text, TERM)) expected.push({key: keyOf(product.label, feature.label), source: true});
}

let browser, host, temporary;
let observed = null;
let failure = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-accept-'));
  const html = await fs.readFile(ARG_PAGE ? path.resolve(ARG_PAGE) : path.join(directory, 'prototype.html'));
  await fs.writeFile(path.join(temporary, 'lab.html'), html);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(html)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  await browser.click('[data-reader-task=find-product-fees]');
  const field = await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.indexOf(' + JSON.stringify(FIELD) + ')>=0);if(!o)throw Error("no query field named ' + FIELD + '");s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.value})()');
  await browser.fill('[name=reader-query-value]', TERM);
  const plan = await evaluate('({query:autoFEReader.plan.query,status:(document.querySelector("[data-reader-query-status]")??{}).textContent??null})');
  const rows = await evaluate('[...document.querySelectorAll("[data-record]")].map(r=>({product:(r.querySelector("[data-property=product] [data-reference-label]")??{}).textContent?.trim()??null,label:(r.querySelector("[data-record-label]")??{}).textContent?.trim()??null,pricing:(r.querySelector("[data-property=pricing]")??{}).textContent??""}))');
  observed = {field, query: plan.query, status: plan.status, rows};
} catch (error) {
  failure = String(error?.message ?? error).split('\n')[0].slice(0, 240);
} finally {
  try {
    await browser?.close();
    await host?.close();
    if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200});
  } catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

const problems = [];
if (failure) problems.push('the page could not answer the task at all: ' + failure);
if (observed) {
  if (JSON.stringify(observed.query) !== JSON.stringify({pricing: TERM})) problems.push(`the control did not apply the intended condition on ${FIELD} (query=${JSON.stringify(observed.query)})`);
  // Judge each returned row by the queried field, answering the declared sentence: every returned
  // row's pricing text must mention the term. A row that mentions it elsewhere is still not an answer.
  const notMentioning = observed.rows.filter(row => !asWord(row.pricing, TERM)).map(row => keyOf(row.product, row.label));
  const expectedKeys = new Set(expected.map(e => e.key));
  const returnedKeys = new Set(observed.rows.map(row => keyOf(row.product, row.label)));
  const missing = [...expectedKeys].filter(k => !returnedKeys.has(k));
  if (notMentioning.length) problems.push(`${notMentioning.length} returned row(s) do not mention ${TERM} in ${FIELD}: ${notMentioning.join(', ')}`);
  if (missing.length) problems.push(`${missing.length} source row(s) that do mention ${TERM} are missing from the answer: ${missing.join(', ')}`);
  if (!observed.rows.length) problems.push(`the query returned no row at all, so it does not satisfy "at least one row"`);
}

const ok = problems.length === 0;
console.log(JSON.stringify({
  ok, task: 'find-fee-rows-by-pricing-term', page: ARG_PAGE ? path.basename(ARG_PAGE) : 'prototype.html',
  field: observed?.field ?? null, term: TERM, status: observed?.status ?? null,
  expectedRows: expected.length, returnedRows: observed?.rows.length ?? null,
  problems,
}, null, 1));
if (!ok) process.exitCode = 1;
