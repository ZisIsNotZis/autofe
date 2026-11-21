// Frozen candidate entry point (second of two, deliberately a different business task than the
// huawei candidate: this one is not a budget query, it is per-row completeness of stated figures).
//
//   node benchmarks/candidates/stripe-com-pricing-2026-11-21/judge.mjs
//
// Exit 0 = the frozen bytes are intact AND every fee row the reader can see states exactly the
//          figures the frozen source states for that row (no invented clause, no dropped clause).
// Exit 1 = identity mismatch, or a row's figure set differs; both name the file or row involved.
//
// The judgement reads NOTHING from the working tree except the four harness modules listed in
// MANIFEST.json under "toolchain", which are hashed and must match too. Its two sides are frozen
// copies here: source/dom-1440.html (expected) and prototype.html (observed).
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {sourceRows, expectedFor, figureSignatures, COLUMNS} from './derive-expected.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repository = path.resolve(here, '../../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const failures = [];

// 1. Identity. A frozen candidate whose bytes moved is no longer the thing that was judged.
const manifest = JSON.parse(await fs.readFile(path.join(here, 'MANIFEST.json'), 'utf8'));
const frozen = Object.fromEntries(Object.entries(manifest.files).map(([file, identity]) => [file, `${identity.size} ${identity.sha256.slice(0, 16)}`]));
for (const [file, expected] of Object.entries(manifest.files)) {
  let bytes;
  try { bytes = await fs.readFile(path.join(here, file)); }
  catch (error) { failures.push(`frozen file is missing: ${file} (${error.code})`); continue; }
  const actual = {size: bytes.length, sha256: hash(bytes)};
  if (expected.size !== actual.size || expected.sha256 !== actual.sha256)
    failures.push(`frozen file identity mismatch: ${file} (MANIFEST says ${expected.size} B ${expected.sha256.slice(0, 16)}, disk has ${actual.size} B ${actual.sha256.slice(0, 16)})`);
}
for (const [file, expected] of Object.entries(manifest.toolchain)) {
  let bytes;
  try { bytes = await fs.readFile(path.join(repository, file)); }
  catch { failures.push(`harness module is missing: ${file}`); continue; }
  if (hash(bytes) !== expected.sha256) failures.push(`harness module drifted from the frozen toolchain: ${file} (${expected.sha256.slice(0, 16)} -> ${hash(bytes).slice(0, 16)}); re-freeze, do not silently re-judge`);
}
if (failures.length) {
  process.stdout.write(JSON.stringify({ok: false, stage: 'identity', candidate: manifest.id, failures}, null, 2) + '\n');
  await new Promise(done => process.stdout.write('', done));
  process.exit(1);
}

// 2. Expected: one figure set per (product, row label), read out of the frozen source DOM.
const sourceBytes = await fs.readFile(path.join(here, 'source/dom-1440.html'));
const sourceHtml = sourceBytes.toString('utf8');
// The two sides must describe the same source, and the link is the model's own declaration, not
// my say-so: the model names the sha256 of the source document it was built from. If the frozen dom
// here is not that document, the expectations below are about a different page than the one the
// delivered page claims -- judging would be meaningless, so it fails here.
const frozenModelBytes = await fs.readFile(path.join(here, 'model.json'));
const declaredSources = (JSON.parse(frozenModelBytes.toString('utf8')).sources ?? []).map(source => source.sha256);
if (!declaredSources.includes(hash(sourceBytes)))
  failures.push(`the frozen source DOM is not the document the frozen model declares (dom ${hash(sourceBytes).slice(0, 16)}, model declares ${declaredSources.map(s => s.slice(0, 16)).join(', ') || 'nothing'})`);
const rows = sourceRows(sourceHtml);
const keyOf = (product, label) => String(product).trim() + '\u0000' + String(label).trim();
const expected = new Map(rows.map(row => [keyOf(row.productTitle, row.label), {row, figures: expectedFor(row)}]));
const judgedFigures = rows.reduce((n, row) => n + expectedFor(row).length, 0);

// 3. Observed: every row the reader shows on the frozen delivered page, through its own control.
const {createArtifactHost} = await import(pathToFileURL(path.join(repository, 'semantic/artifact-host.mjs')).href);
const {launchBrowser} = await import(pathToFileURL(path.join(repository, 'semantic/test-browser.mjs')).href);
const page = await fs.readFile(path.join(here, 'prototype.html'));
const frozenModel = JSON.parse(frozenModelBytes.toString('utf8'));
const sortKeys = value => Array.isArray(value) ? value.map(sortKeys) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])])) : value;

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-candidate-stripe-'));
let browser, host, observed = [], modelInPageIsFrozen = null;
try {
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait, click} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});

  const inlined = await evaluate('JSON.stringify(globalThis.AUTOFE_READER.model)');
  const inlinedHash = hash(JSON.stringify(sortKeys(JSON.parse(inlined)))), frozenHash = hash(JSON.stringify(sortKeys(frozenModel)));
  modelInPageIsFrozen = inlinedHash === frozenHash;
  if (!modelInPageIsFrozen) failures.push(`the page's inlined model is not the frozen model.json (page ${inlinedHash.slice(0, 16)}, frozen ${frozenHash.slice(0, 16)})`);

  await click(`[data-reader-task=${COLUMNS.task}]`);
  await wait(`Boolean(document.querySelector("${COLUMNS.recordSelector}"))`);
  // Read each row's own identity and pricing text. No ids, counts or values are taken from the
  // model here: what is compared is what a reader can actually see on the row.
  observed = await evaluate(`[...document.querySelectorAll(${JSON.stringify(COLUMNS.recordSelector)})].map(row => ({
    product: row.querySelector(${JSON.stringify(COLUMNS.productLabel)})?.textContent?.trim() ?? null,
    label: row.querySelector('[data-record-label]')?.textContent?.trim() ?? null,
    pricing: row.querySelector(${JSON.stringify(COLUMNS.pricing)})?.textContent ?? null,
  }))`);
} catch (error) {
  failures.push('the page could not present the task at all: ' + String(error?.message ?? error).split(';')[0].slice(0, 240));
} finally {
  try { await browser?.close(); await host?.close(); await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200}); }
  catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

// 4. Both directions, per row.
const unequal = [];
if (!failures.some(failure => failure.startsWith('the page could not present'))) {
  const byKey = new Map();
  for (const row of observed) {
    if (row.product === null || row.label === null || row.pricing === null) {
      failures.push(`a row on the page has no product, no label or no pricing text: ${JSON.stringify(row).slice(0, 200)}`);
      continue;
    }
    const key = keyOf(row.product, row.label);
    if (byKey.has(key)) failures.push(`the page shows two rows for the same product and label: ${row.product} / ${row.label}`);
    byKey.set(key, row);
  }
  for (const [key, want] of expected) {
    const row = byKey.get(key);
    if (!row) { failures.push(`a source fee row is missing from the page: ${key.replace('\u0000', ' / ')}`); continue; }
    const got = [...figureSignatures(row.pricing)].sort();
    const sourceOnly = want.figures.filter(f => !got.includes(f));
    const recordOnly = got.filter(f => !want.figures.includes(f));
    if (!sourceOnly.length && !recordOnly.length) continue;
    unequal.push({row: key.replace('\u0000', ' / '), sourceOnly, recordOnly});
    const parts = [];
    if (recordOnly.length) parts.push(`${recordOnly.length} figure(s) the frozen source does not state for this row (${recordOnly.slice(0, 5).join(', ')})`);
    if (sourceOnly.length) parts.push(`${sourceOnly.length} figure(s) the frozen source states for this row that the row lost (${sourceOnly.slice(0, 5).join(', ')})`);
    failures.push(`${key.replace('\u0000', ' / ')}: ` + parts.join('; '));
  }
  for (const key of byKey.keys()) if (!expected.has(key)) failures.push(`a row on the page has no fee row in the frozen source: ${key.replace('\u0000', ' / ')}`);
}

const reading = {
  ok: failures.length === 0,
  candidate: manifest.id,
  task: manifest.task,
  frozen,
  sourceRows: rows.length,
  rowsOnPage: observed.length,
  judgedFigures,
  figureSetsEqual: expected.size - unequal.length,
  modelInPageIsFrozen,
  unequal,
  failures,
};
console.log(JSON.stringify(reading, null, 2));
if (failures.length) process.exitCode = 1;
