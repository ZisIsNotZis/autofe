// #1789: "zero prior knowledge" as a thing a reader DOES, not a thing the DOM contains.
//
// The earlier claim ("the values can be seen before typing anything") rested on two <option> nodes
// inside a datalist -- a native popup that was never shown, could not be shown in the isolated
// browser, and no test had opened. Node counts are not experience evidence, so this judges the
// interaction instead:
//
//   1. a reader who has never seen this source can find, on the delivered page, a control that says
//      the source has specific wordings for this field;
//   2. OPENING it (a real click) puts the source's own wordings on screen as buttons;
//   3. PRESSING one fills the condition and the answer changes to that value's rows;
//   4. picking by button and typing the same word produce the same answer, character for character.
//
// Exit 0 = every step happened. Exit 1 = it did not, and the step that failed is printed.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildReaderDocument} from '../../../semantic/build-reader.mjs';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const directory = path.dirname(fileURLToPath(import.meta.url));
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const argPage = process.argv.includes('--page-from') ? process.argv[process.argv.indexOf('--page-from') + 1] : null;
// The field is named by the source's own vocabulary, not by an engine term.
const FIELD = 'imageKind';

let browser, host, temporary;
const steps = [];
const step = async (name, fn) => {
  try { const value = await fn(); steps.push({name, ok: true, ...(value === undefined ? {} : {value})}); return value; }
  catch (error) { steps.push({name, ok: false, error: String(error?.message ?? error).slice(0, 240)}); throw error; }
};
let observed;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-discover-'));
  const html = await fs.readFile(argPage ? path.resolve(argPage) : path.join(directory, 'prototype.html'), 'utf8');
  await fs.writeFile(path.join(temporary, 'lab.html'), html);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(html)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait, fill, click} = browser;
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)', {timeout: 30000});

  const list = '[data-reader-value-list]';
  await step('open the picture-choosing task', () => click('[data-reader-task=find-method-for-image]'));
  await step('name the field the reader is asking about', () => fill('[name=reader-query-field]', FIELD));

  // 1. The control exists and is CLOSED: discovery must be the reader's act, not a wall of text.
  const before = await step('read the collapsed control', () => evaluate(`(()=>{const d=document.querySelector('${list}');
    const s=d?.querySelector('summary');const r=s?.getBoundingClientRect();
    return {present:Boolean(d),hidden:d?.hidden??null,open:d?.open??null,summary:(s?.textContent??'').trim(),
      summaryHeight:r?Math.round(r.height):null,chipCount:d?d.querySelectorAll('[data-reader-query-value-choice]').length:null,
      chipsVisible:d?[...d.querySelectorAll('[data-reader-query-value-choice]')].some(c=>c.getBoundingClientRect().height>0):null};})()`));
  if (!before.present || before.hidden) throw Error('the page offers no value list for this field');
  if (before.open) throw Error('the list starts opened, so it is not the reader who opens it');
  if (!before.summary) throw Error('the collapsed control has no wording a reader could act on');
  if (before.chipsVisible) throw Error('the values are already visible while the list is collapsed');
  if (before.summaryHeight === null || before.summaryHeight > 100) throw Error('the collapsed control is too tall to sit in the row');

  // 2. A real click opens it and the source's own wordings appear as buttons.
  await step('open the value list', () => click(`${list} > summary`));
  const opened = await step('read the opened list', () => evaluate(`(()=>{const d=document.querySelector('${list}');
    const chips=[...d.querySelectorAll('[data-reader-query-value-choice]')];
    return {open:d.open,values:chips.map(c=>c.dataset.readerQueryValueChoice),labels:chips.map(c=>c.textContent.trim()),
      visible:chips.map(c=>c.getBoundingClientRect().height>0),note:(d.querySelector('[data-reader-value-list-note]')?.textContent??'').trim()};})()`));
  if (!opened.open) throw Error('clicking the summary did not open the list');
  if (!opened.values.length) throw Error('the opened list offers no values');
  if (!opened.visible.every(Boolean)) throw Error('some values in the opened list are not actually on screen');
  if (!opened.note) throw Error('the opened list does not say what it is');

  // 3. Pressing one fills the condition and the answer becomes that value's rows.
  const target = opened.values[0];
  await step('press the first value', () => click(`${list} [data-reader-query-value-choice="${target}"]`));
  const byButton = await step('read the answer after pressing', () => evaluate(`(()=>({query:autoFEReader.plan.query,
    rows:[...document.querySelectorAll('[data-record]')].map(r=>r.dataset.record).sort(),
    shown:(document.querySelector('[data-reader-query-status]')?.textContent??'').trim(),verify:autoFEReader.verify().ok}))()`));
  if (JSON.stringify(byButton.query) !== JSON.stringify({[FIELD]: target}))
    throw Error('pressing the value did not become the condition: ' + JSON.stringify(byButton.query));
  if (!byButton.rows.length) throw Error('the chosen value answers no rows');
  if (!byButton.verify) throw Error('the page does not verify after choosing from the list');

  // 4. Same answer as typing it: the button is a shortcut, not a different question.
  await step('clear the condition', () => click('[data-reader-clear-query]'));
  await step('type the same word by hand', () => fill('[name=reader-query-value]', target));
  const byTyping = await step('read the answer after typing', () => evaluate(`(()=>({query:autoFEReader.plan.query,
    rows:[...document.querySelectorAll('[data-record]')].map(r=>r.dataset.record).sort()}))()`));
  observed = {before, opened, target, byButton, byTyping,
    identicalByButtonAndTyping: JSON.stringify(byButton.query) === JSON.stringify(byTyping.query)
      && JSON.stringify(byButton.rows) === JSON.stringify(byTyping.rows)};
} catch (error) {
  observed = {...observed, error: String(error?.message ?? error)};
} finally {
  try { await browser?.close(); await host?.close(); if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200}); }
  catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

const failures = [];
if (observed?.error) failures.push(observed.error);
if (observed && !observed.error && observed.identicalByButtonAndTyping === false)
  failures.push('choosing the value and typing it gave different answers');
const report = {ok: failures.length === 0, page: argPage ? path.basename(argPage) : 'prototype.html',
  field: FIELD, steps, observed, failures};
const out = argPage ? path.join(path.dirname(path.resolve(argPage)), 'accept-attire-discovery.json') : path.join(directory, 'accept-attire-discovery.json');
await fs.writeFile(out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
if (failures.length) process.exitCode = 1;
